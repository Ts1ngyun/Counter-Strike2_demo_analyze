import { useEffect, useRef, useState, type ReactNode } from 'react';
import { panoramaImage } from './backdrop';
import { CommandShelf } from './CommandShelf';
import { Recording } from './Recording';
import {
  defaults,
  plain,
  paintKey,
  weaponClass,
  skies,
  finishes,
  decals,
  type Look,
  type Sky,
  type Paint,
  type Finish,
  type Decal,
} from './look';
import { stickerImage, finishColors } from './paintTexture';
import type { ScenePlayer } from './scene';

type Props = {
  collision: boolean;
  fileEditor: ReactNode;
  clipShelf: ReactNode;
  demoKey: string;
  prepareTake: () => number | null;
  lockOutput: (edge: number) => (() => void) | undefined;
  ready: (tick: number) => boolean;
  open: boolean;
  t: (zh: string, en: string) => string;
  focus?: ScenePlayer;
  look: Look;
  change: (next: Look | ((current: Look) => Look)) => void;
  persistError: boolean;
  range: { start: number; end?: number } | null;
  tick: number;
  canCapture: boolean;
  markIn: () => void;
  markOut: () => void;
  clearRange: () => void;
  canvas: () => HTMLCanvasElement | null;
  startTake: () => void;
  playing: boolean;
  name: string;
};
export function StudioPanel({
  collision,
  fileEditor,
  clipShelf,
  demoKey,
  prepareTake,
  lockOutput,
  ready,
  open,
  t,
  focus,
  look,
  change,
  persistError,
  range,
  tick,
  canCapture,
  markIn,
  markOut,
  clearRange,
  canvas,
  startTake,
  playing,
  name,
}: Props) {
  const [tab, setTab] = useState<'file' | 'look' | 'edit' | 'commands'>('file');
  const slot = focus ? paintKey(focus.id, focus.weapon) : '';
  const paint = look.paints[slot] || plain;
  const editable = !!focus && !!weaponClass(focus.weapon);
  const skyNames = [
    t('棚拍', 'Studio'),
    t('暮色', 'Dusk'),
    t('夜幕', 'Night'),
    t('关闭 · 黑底', 'Off · black'),
    t('色键绿幕', 'Chroma green'),
    t('本地全景', 'Local panorama'),
  ];
  const [importError, setImportError] = useState(false);
  const importToken = useRef(0),
    skyImport = useRef(0);
  const [skyError, setSkyError] = useState(false);
  useEffect(
    () => () => {
      skyImport.current++;
    },
    [],
  );
  async function importSky(file: File) {
    const token = ++skyImport.current;
    setSkyError(false);
    try {
      const panorama = await panoramaImage(file);
      if (token === skyImport.current) change((current) => ({ ...current, sky: 'panorama', panorama }));
    } catch {
      if (token === skyImport.current) setSkyError(true);
    }
  }
  useEffect(() => {
    setImportError(false);
    return () => {
      importToken.current++;
    };
  }, [slot]);
  function patch(fields: Partial<Paint>) {
    change((current) => ({
      ...current,
      paints: { ...current.paints, [slot]: { ...(current.paints[slot] || plain), ...fields } },
    }));
  }
  async function importSticker(file: File) {
    const token = ++importToken.current;
    setImportError(false);
    try {
      const image = await stickerImage(file);
      if (token === importToken.current) patch({ image, decal: 'custom' });
    } catch {
      if (token === importToken.current) setImportError(true);
    }
  }
  return (
    <aside className="studio-side" aria-label={t('剪辑工作室', 'Clip studio')} hidden={!open}>
      <nav className="studio-tabs" aria-label={t('工作室工具', 'Studio tools')}>
        {(['file', 'look', 'edit', 'commands'] as const).map((id, i) => (
          <button type="button" key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>
            {[t('文件', 'File'), t('预览', 'Preview'), t('剪辑', 'Edit'), t('指令', 'Commands')][i]}
          </button>
        ))}
      </nav>
      <div hidden={tab !== 'file'}>{fileEditor}</div>
      {open && tab === 'look' && (
        <div>
          <section className="studio-section">
            <h3>{t('网页预览外观', 'Web preview appearance')}</h3>
            <label>
              {t('天空背景', 'Sky backdrop')}
              <select
                value={look.sky}
                onChange={(e) => {
                  skyImport.current++;
                  change({ ...look, sky: e.target.value as Sky });
                }}
              >
                {skies.map((s, i) => (
                  <option value={s} key={s} disabled={s === 'panorama' && !look.panorama}>
                    {skyNames[i]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('地图材质', 'Map surface')}
              <select
                disabled={!collision}
                value={look.surface}
                onChange={(e) => change({ ...look, surface: e.target.value as Look['surface'] })}
              >
                <option value="sand">{t('砂岩', 'Sandstone')}</option>
                <option value="slate">{t('石墨', 'Graphite')}</option>
                <option value="blueprint">{t('蓝图', 'Blueprint')}</option>
              </select>
            </label>
            {!collision && (
              <small>{t('载入碰撞地图后可切换材质。', 'Surface styles require a collision map.')}</small>
            )}
            <label>
              {t('拍摄画幅', 'Aspect ratio')}
              <select
                value={look.format}
                onChange={(e) => change({ ...look, format: e.target.value as Look['format'] })}
              >
                <option value="fit">{t('适应画布', 'Fit stage')}</option>
                <option value="wide">16∶9</option>
                <option value="portrait">9∶16</option>
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={look.grid}
                onChange={(e) => change({ ...look, grid: e.target.checked })}
              />
              {t('地面网格', 'Ground grid')}
            </label>
            <label>
              <input
                type="checkbox"
                checked={look.hud}
                onChange={(e) => change({ ...look, hud: e.target.checked })}
              />
              {t('画面标注', 'Scene HUD')}
            </label>
            <details className="studio-custom">
              <summary>{t('导入全景天空', 'Import panoramic sky')}</summary>
              <label>
                {t('选择 2∶1 全景图', 'Choose 2∶1 panorama')}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) void importSky(file);
                  }}
                />
              </label>
              <small>JPG / PNG / WebP · ≤ 8 MB · ≤ 8192 × 4096</small>
              {look.panorama && (
                <button
                  type="button"
                  onClick={() => {
                    skyImport.current++;
                    change({
                      ...look,
                      panorama: undefined,
                      sky: look.sky === 'panorama' ? 'studio' : look.sky,
                    });
                  }}
                >
                  {t('移除全景', 'Remove panorama')}
                </button>
              )}
              {skyError && (
                <small role="alert">
                  {t(
                    '请选择 2∶1 全景图，并检查格式与大小。',
                    'Choose a 2∶1 panorama within the listed limits.',
                  )}
                </small>
              )}
            </details>
          </section>
          <section className="studio-section">
            <h3>{t('选手装备外观', 'Player loadout')}</h3>
            <p>
              {focus
                ? focus.name + ' · ' + (focus.weapon || '—')
                : t('请先选择选手。', 'Select a player first.')}
            </p>
            {!editable && focus && (
              <p>{t('当前装备无可涂装模型。', 'No paintable prop for this equipment.')}</p>
            )}
            <label>
              {t('涂装', 'Finish')}
              <select
                disabled={!editable}
                value={paint.finish}
                onChange={(e) => patch({ finish: e.target.value as Finish, tint: undefined })}
              >
                {finishes.map((v, i) => (
                  <option key={v} value={v}>
                    {
                      [
                        t('石墨', 'Graphite'),
                        t('赤铜', 'Copper'),
                        t('冰川', 'Glacier'),
                        t('信号黄', 'Signal'),
                      ][i]
                    }
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('机身贴纸', 'Body decal')}
              <select
                disabled={!editable}
                value={paint.decal}
                onChange={(e) => patch({ decal: e.target.value as Decal })}
              >
                {decals.map((v, i) => (
                  <option key={v} value={v} disabled={v === 'custom' && !paint.image}>
                    {
                      [
                        t('无', 'None'),
                        t('双斜纹', 'Stripes'),
                        t('菱形', 'Diamond'),
                        t('交叉', 'Cross'),
                        t('自定义', 'Custom'),
                      ][i]
                    }
                  </option>
                ))}
              </select>
            </label>
            {editable && (
              <details className="studio-custom">
                <summary>{t('自定义外观', 'Custom artwork')}</summary>
                <label>
                  {t('自定义漆色', 'Custom paint')}
                  <input
                    type="color"
                    value={paint.tint || finishColors[paint.finish]}
                    onChange={(e) => patch({ tint: e.target.value })}
                  />
                </label>
                <label>
                  {t('导入 PNG 贴纸', 'Import PNG decal')}
                  <input
                    type="file"
                    accept="image/png"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) void importSticker(f);
                    }}
                  />
                </label>
                <small>PNG · ≤ 2 MB · ≤ 2048 × 2048</small>
                <label>
                  {t('贴纸位置', 'Decal position')}
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step=".02"
                    disabled={paint.decal === 'none'}
                    value={paint.offset ?? 0.52}
                    onChange={(e) => patch({ offset: e.target.valueAsNumber })}
                  />
                </label>
                <label>
                  {t('贴纸旋转', 'Decal angle')}
                  <input
                    type="range"
                    min="-180"
                    max="180"
                    step="5"
                    disabled={paint.decal === 'none'}
                    value={paint.angle ?? 0}
                    onChange={(e) => patch({ angle: e.target.valueAsNumber })}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    importToken.current++;
                    change((current) => {
                      const paints = { ...current.paints };
                      delete paints[slot];
                      return { ...current, paints };
                    });
                  }}
                >
                  {t('还原这件装备', 'Reset this weapon')}
                </button>
              </details>
            )}
            {importError && (
              <small role="alert">
                {t(
                  '贴纸导入失败，请检查 PNG 格式、尺寸和大小。',
                  'Import failed. Check PNG format, dimensions and file size.',
                )}
              </small>
            )}
            <small>
              {t(
                '原创示意模型。外观按本地录像、选手和装备保存。',
                'Original schematic props. Looks are saved locally per demo, player and weapon.',
              )}
            </small>
          </section>
          <button
            type="button"
            onClick={() => {
              skyImport.current++;
              change({ ...defaults, panorama: look.panorama, paints: look.paints });
            }}
          >
            {t('复位场景设置', 'Reset scene settings')}
          </button>
        </div>
      )}
      <div hidden={tab !== 'edit'}>
        <section className="studio-section">
          <h3>{t('剪辑区间', 'Clip range')}</h3>
          <code>{range ? range.start + ' → ' + (range.end ?? '…') : 'tick ' + tick}</code>
          <div>
            <button disabled={!canCapture} onClick={markIn}>
              {t('设入点', 'Set in')}
            </button>{' '}
            <button disabled={!canCapture || !range || tick <= range.start} onClick={markOut}>
              {t('设出点', 'Set out')}
            </button>{' '}
            {range && <button onClick={clearRange}>{t('清除', 'Clear')}</button>}
          </div>
        </section>
        <Recording
          demoKey={demoKey}
          prepare={prepareTake}
          lockOutput={lockOutput}
          ready={ready}
          canvas={canvas}
          play={startTake}
          playing={playing}
          disabled={!canCapture || (!!range && range.end === undefined)}
          name={name}
          t={t}
        />
        {open && tab === 'edit' && clipShelf}
      </div>
      <div hidden={tab !== 'commands'}>
        {open && tab === 'commands' && <CommandShelf tick={tick} t={t} />}
      </div>
      {persistError && (
        <p role="status">
          {t(
            '浏览器存储不可用，本次更改仅在当前页面有效。',
            'Browser storage unavailable. Changes apply to this page only.',
          )}
        </p>
      )}
    </aside>
  );
}
