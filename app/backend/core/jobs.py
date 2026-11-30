import sqlite3,json,time,uuid,threading,multiprocessing,os
from pathlib import Path
from .backup import backup_before_migration
from .fact_cache import replay_gaps
from .common import APP,DATA,VERSION,dumps,read_json,fingerprint,hash_file,check_cancel
import importlib.metadata

_schema_lock = threading.RLock()
_JOB_SCHEMA_VERSION = 1

class _Connection(sqlite3.Connection):
    def __exit__(self, *args):
        try:
            return super().__exit__(*args)
        finally:
            self.close()

def connect():
    # First uploads may arrive together before WAL and the schema exist.
    with _schema_lock:
        return _connect()

def _connect():
    DATA.mkdir(parents=True,exist_ok=True)
    c = sqlite3.connect(DATA/'jobs.sqlite', timeout=30, factory=_Connection)
    c.row_factory = sqlite3.Row
    try:
        if c.execute('PRAGMA user_version').fetchone()[0] < _JOB_SCHEMA_VERSION:
            _migrate(c)
    except BaseException:
        c.close()
        raise
    return c


def _migrate(c):
    for attempt in range(100):
        try:
            c.execute('PRAGMA journal_mode=WAL')
            break
        except sqlite3.OperationalError as error:
            if 'locked' not in str(error) or attempt == 99:
                raise
            time.sleep(.05)
    c.executescript('CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, demo_hash TEXT, filename TEXT, source TEXT, status TEXT, stage TEXT, detail TEXT, config TEXT, result TEXT, error TEXT, created REAL, updated REAL); CREATE TABLE IF NOT EXISTS module_runs(job_id TEXT,module_id TEXT,status TEXT,cache_key TEXT,error TEXT,PRIMARY KEY(job_id,module_id));')
    c.execute('CREATE TABLE IF NOT EXISTS job_import_identity(job_id TEXT PRIMARY KEY,identity TEXT NOT NULL)')
    c.execute('BEGIN IMMEDIATE')
    if not c.execute("SELECT 1 FROM sqlite_master WHERE name='matches'").fetchone():
        backup_before_migration(DATA/'jobs.sqlite', DATA/'migrations'/'before-match-index.sqlite')
    statements = f'''
      CREATE TABLE IF NOT EXISTS matches(match_key TEXT PRIMARY KEY, demo_hash TEXT, created REAL);
      CREATE TABLE IF NOT EXISTS match_jobs(job_id TEXT PRIMARY KEY, match_key TEXT NOT NULL);
      CREATE TRIGGER IF NOT EXISTS register_match AFTER INSERT ON jobs BEGIN
        INSERT OR IGNORE INTO matches VALUES(CASE WHEN length(NEW.demo_hash)=64 AND NEW.demo_hash NOT GLOB '*[^0-9a-f]*' THEN NEW.demo_hash ELSE NEW.id END,NEW.demo_hash,NEW.created);
        INSERT OR IGNORE INTO match_jobs VALUES(NEW.id,CASE WHEN length(NEW.demo_hash)=64 AND NEW.demo_hash NOT GLOB '*[^0-9a-f]*' THEN NEW.demo_hash ELSE NEW.id END);
      END;
      INSERT OR IGNORE INTO matches SELECT CASE WHEN length(demo_hash)=64 AND demo_hash NOT GLOB '*[^0-9a-f]*' THEN demo_hash ELSE id END,demo_hash,MIN(created) FROM jobs GROUP BY CASE WHEN length(demo_hash)=64 AND demo_hash NOT GLOB '*[^0-9a-f]*' THEN demo_hash ELSE id END;
      INSERT OR IGNORE INTO match_jobs SELECT id,CASE WHEN length(demo_hash)=64 AND demo_hash NOT GLOB '*[^0-9a-f]*' THEN demo_hash ELSE id END FROM jobs;
      CREATE INDEX IF NOT EXISTS queued_jobs ON jobs(created, id) WHERE status='queued';
      PRAGMA user_version = {_JOB_SCHEMA_VERSION};
    '''
    # executescript commits the existing writer transaction. Execute complete
    # statements individually to keep the backup and schema upgrade serialized.
    statement = ''
    for line in statements.splitlines(keepends=True):
        statement += line
        if sqlite3.complete_statement(statement):
            c.execute(statement)
            statement = ''
    c.commit()

def list_matches():
    """One file identity with all analysis versions retained as jobs."""
    with connect() as c:
        rows = c.execute('''SELECT * FROM (
          SELECT j.*, m.match_key,
            COUNT(*) OVER(PARTITION BY m.match_key) AS analysis_count,
            ROW_NUMBER() OVER(PARTITION BY m.match_key ORDER BY
              CASE j.status WHEN 'succeeded' THEN 0 WHEN 'partial' THEN 1 ELSE 2 END,
              j.created DESC) AS position
          FROM jobs j JOIN match_jobs m ON m.job_id=j.id
        ) WHERE position=1 ORDER BY created DESC''').fetchall()
    return [{**{k:v for k,v in dict(row).items() if k != 'position'},
             'identity_status': 'sha256' if row['match_key'] == row['demo_hash'] else 'unverified'} for row in rows]
def update(job_id,**values):
    values['updated']=time.time()
    with connect() as c:c.execute('UPDATE jobs SET '+','.join(k+'=?' for k in values)+' WHERE id=?',list(values.values())+[job_id])
def get(job_id):
    with connect() as c:row=c.execute('SELECT * FROM jobs WHERE id=?',(job_id,)).fetchone()
    return dict(row) if row else None
def list_jobs():
    with connect() as c:return [dict(r) for r in c.execute('SELECT * FROM jobs ORDER BY created DESC')]
def create(demo_hash,filename,source,config):
    jid=uuid.uuid4().hex
    with connect() as c:c.execute('INSERT INTO jobs VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',(jid,demo_hash,filename,str(source),'queued','排队','等待独立工作进程',dumps(config),None,None,time.time(),time.time()))
    return get(jid)

def fact_import_identity():
    """Same extraction signature as pipeline.fact_identity, without demo/fields."""
    return {'parser':{'name':'demoparser2','version':importlib.metadata.version('demoparser2')},
            'normalization':VERSION,
            'adapter_code':fingerprint({x:hash_file(APP/x) for x in
                ['backend/adapters/demo/parser.py','backend/adapters/demo/container.py','backend/core/field_catalog.py']})}


def create_or_reuse(demo_hash, filename, source, config, versions):
    """Atomically coalesce identical imports; retries remain explicit new jobs."""
    encoded = dumps(config)
    facts = fact_import_identity()
    identity = dumps({'versions':versions,'facts':facts})
    with connect() as c:
        c.execute('BEGIN IMMEDIATE')
        rows = c.execute("SELECT * FROM jobs WHERE demo_hash=? AND config=? AND status IN ('queued','running','succeeded','partial') ORDER BY created DESC", (demo_hash, encoded)).fetchall()
        for row in rows:
            candidate = dict(row)
            if candidate['status'] in ('queued', 'running'):
                tagged = c.execute('SELECT identity FROM job_import_identity WHERE job_id=?', (candidate['id'],)).fetchone()
                if not tagged or tagged['identity'] != identity:
                    continue
            if candidate['status'] in ('succeeded', 'partial'):
                try:
                    result = read_json(candidate['result'])
                    if result.get('facts_path') and replay_gaps(Path(result['facts_path']), result.get('demo', {})):
                        continue
                    if any(not result.get('modules', {}).get(mid, {}).get('metrics') or
                           any(m.get('algorithm_version') != version or
                               any(m.get('identities', {}).get('facts', {}).get(k) != v for k,v in facts.items())
                               for m in result['modules'][mid]['metrics'])
                           for mid, version in versions.items()):
                        continue
                except (OSError, ValueError, TypeError, AttributeError):
                    continue
            return candidate, True
        jid = uuid.uuid4().hex
        now = time.time()
        c.execute('INSERT INTO jobs VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
                  (jid,demo_hash,filename,str(source),'queued','排队','等待独立工作进程',encoded,None,None,now,now))
        c.execute('INSERT INTO job_import_identity VALUES(?,?)', (jid,identity))
        return dict(c.execute('SELECT * FROM jobs WHERE id=?', (jid,)).fetchone()), False
def module_run(jid,mid,status,key=None,error=None):
    with connect() as c:c.execute('INSERT OR REPLACE INTO module_runs VALUES(?,?,?,?,?)',(jid,mid,status,key,error))
def cancel_path(jid):return DATA/'cancellation'/jid
def cancel(jid):
    with connect() as con:
        con.execute('BEGIN IMMEDIATE')
        row = con.execute('SELECT status FROM jobs WHERE id=?', (jid,)).fetchone()
        if row is None:
            raise KeyError(jid)
        if row['status'] == 'queued':
            con.execute("UPDATE jobs SET status='cancelled',stage='已取消',detail='未开始解析',updated=? WHERE id=?",
                        (time.time(), jid))
        elif row['status'] == 'running':
            path = cancel_path(jid)
            path.parent.mkdir(parents=True, exist_ok=True)
            try:
                path.touch(exist_ok=False)
            except FileExistsError:
                pass  # Repeated requests must not extend the grace period.
            con.execute('UPDATE jobs SET detail=?,updated=? WHERE id=?',
                        ('正在取消；原生解析无法中断时将在 2 秒内结束工作进程', time.time(), jid))


def claim_next():
    with connect() as con:
        row = con.execute("SELECT id FROM jobs WHERE status='queued' ORDER BY created,id LIMIT 1").fetchone()
        if row is None:
            return None
        jid = row['id']
        claimed = con.execute("UPDATE jobs SET status='running',stage='准备',updated=? WHERE id=? AND status='queued'",
                              (time.time(), jid))
        return jid if claimed.rowcount else None


def finish_running(jid, status, stage, *, detail=None, error=None):
    with connect() as con:
        con.execute("UPDATE jobs SET status=?,stage=?,detail=COALESCE(?,detail),error=?,updated=? "
                    "WHERE id=? AND status='running'", (status, stage, detail, error, time.time(), jid))


def publish_result(jid, status, detail, result, error):
    with connect() as con:
        con.execute('BEGIN IMMEDIATE')
        check_cancel(cancel_path(jid))
        con.execute("UPDATE jobs SET status=?,stage='完成',detail=?,result=?,error=?,updated=? "
                    "WHERE id=? AND status='running'", (status, detail, result, error, time.time(), jid))


def stop_process(process):
    if process.is_alive():
        process.terminate()
        process.join(3)
        if process.is_alive():
            process.kill()
    process.join()


class Scheduler:
    def __init__(self):
        self.stop = threading.Event()
        self.close_lock = threading.Lock()
        self.running = {}
        self.concurrency = max(1, min(2, int(os.getenv('CS2_WORKERS', '1'))))

    def start(self):
        with connect() as con:
            con.execute("UPDATE jobs SET status='failed',error='上次应用异常退出；可重试',stage='已中断',updated=? "
                        "WHERE status='running'", (time.time(),))
        self.thread = threading.Thread(target=self.loop, daemon=True)
        self.thread.start()

    def loop(self):
        from .pipeline import worker
        spawn = multiprocessing.get_context('spawn')
        while not self.stop.wait(.25):
            for jid, process in list(self.running.items()):
                marker = cancel_path(jid)
                if marker.exists() and time.time() - marker.stat().st_mtime > 2 and process.is_alive():
                    stop_process(process)
                    finish_running(jid, 'cancelled', '已取消', detail='工作进程已结束；未完成缓存不发布')
                elif process.is_alive():
                    continue
                else:
                    process.join()
                    finish_running(jid, 'failed', '失败', error=f'工作进程退出码 {process.exitcode}')
                self.running.pop(jid)
                process.close()
            while len(self.running) < self.concurrency and not self.stop.is_set():
                jid = claim_next()
                if jid is None:
                    break
                process = spawn.Process(target=worker, args=(jid,), daemon=True)
                try:
                    process.start()
                except (OSError, RuntimeError) as error:
                    process.close()
                    finish_running(jid, 'failed', '失败', error=f'无法启动工作进程：{error}')
                    continue
                self.running[jid] = process

    def close(self):
        with self.close_lock:
            self.stop.set()
            self.thread.join()
            for jid, process in self.running.items():
                stop_process(process)
                finish_running(jid, 'cancelled', '应用停止', detail='可重试；已完成缓存保留')
                process.close()
            self.running.clear()
