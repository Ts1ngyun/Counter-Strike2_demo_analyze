import { useState } from 'react';
export function CommandShelf({ tick, t }: { tick: number; t: (zh: string, en: string) => string }) {
  const [chosen, setChosen] = useState('jump'),
    [notice, setNotice] = useState('');
  const entries = [
    ['jump', t('定位当前 tick', 'Seek to this tick'), 'demo_gototick ' + Math.max(0, Math.round(tick))],
    ['pause', t('暂停', 'Pause'), 'demo_pause'],
    ['resume', t('继续', 'Resume'), 'demo_resume'],
    ['slow', t('四分之一速', 'Quarter speed'), 'demo_timescale 0.25'],
    ['normal', t('正常速度', 'Normal speed'), 'demo_timescale 1'],
    ['ui', t('切换播放面板', 'Toggle playback panel'), 'demoui'],
    ['mark', t('标记时间点', 'Mark tick'), 'demo_marktick'],
    ['back', t('返回标记', 'Return to mark'), 'demo_gotomark'],
    ['info', t('录像信息', 'Demo information'), 'demo_info'],
    ['hud', t('仅准星和击杀', 'Crosshair and kills only'), 'cl_draw_only_deathnotices 1'],
    ['restore', t('恢复 HUD', 'Restore HUD'), 'cl_draw_only_deathnotices 0'],
    ['sky', t('关闭二维天空盒', 'Hide 2D skybox'), 'r_drawskybox 0'],
    ['sky-on', t('恢复二维天空盒', 'Restore 2D skybox'), 'r_drawskybox 1'],
    ['gun', t('隐藏持枪模型', 'Hide viewmodel'), 'r_drawviewmodel 0'],
    ['gun-on', t('显示持枪模型', 'Show viewmodel'), 'r_drawviewmodel 1'],
  ];
  const cmd = entries.find((row) => row[0] === chosen)![2];
  return (
    <section className="studio-section">
      <h3>{t('CS2 指令栏', 'CS2 commands')}</h3>
      <label>
        {t('游戏控制台', 'Game console')}
        <select
          value={chosen}
          onChange={(e) => {
            setChosen(e.target.value);
            setNotice('');
          }}
        >
          {entries.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <code>{cmd}</code>
      {['sky', 'sky-on', 'gun', 'gun-on'].includes(chosen) && (
        <p>
          {t(
            '客户端标记为 cheat，能否生效取决于回放环境。',
            'Flagged cheat by the client. Availability depends on the playback environment.',
          )}
        </p>
      )}
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(cmd);
            setNotice(t('已复制', 'Copied') + ' · ' + cmd);
          } catch {
            setNotice(t('请选择上方指令手动复制。', 'Select the command above to copy manually.'));
          }
        }}
      >
        {t('复制指令', 'Copy command')}
      </button>
      <small role="status">{notice}</small>
      <p>
        {t('粘贴到 CS2 控制台。', 'Paste into the CS2 console.')}{' '}
        <a href="https://cs2.poggu.me/dumped-data/command-list/" target="_blank" rel="noreferrer">
          Commands
        </a>{' '}
        ·{' '}
        <a href="https://cs2.poggu.me/dumped-data/convar-list/" target="_blank" rel="noreferrer">
          ConVars
        </a>
      </p>
    </section>
  );
}
