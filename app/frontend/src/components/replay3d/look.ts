export const skies = ['studio', 'dusk', 'night', 'black', 'green', 'panorama'] as const;
export const finishes = ['graphite', 'copper', 'glacier', 'signal'] as const;
export const decals = ['none', 'stripe', 'diamond', 'cross', 'custom'] as const;
export type Sky = (typeof skies)[number];
export type Finish = (typeof finishes)[number];
export type Decal = (typeof decals)[number];
export type Paint = {
  finish: Finish;
  decal: Decal;
  tint?: string;
  image?: string;
  angle?: number;
  offset?: number;
};
export type Look = {
  surface: 'sand' | 'slate' | 'blueprint';
  sky: Sky;
  panorama?: string;
  grid: boolean;
  hud: boolean;
  format: 'fit' | 'wide' | 'portrait';
  paints: Record<string, Paint>;
};
export const plain: Paint = { finish: 'graphite', decal: 'none' };
export const defaults: Look = {
  surface: 'sand',
  sky: 'studio',
  grid: true,
  hud: true,
  format: 'fit',
  paints: {},
};
export function weaponClass(name: string | null) {
  const n = (name || '')
    .toLowerCase()
    .replace(/^weapon_/, '')
    .replace(/[^a-z0-9]/g, '');
  if (
    /^(ak47|m4a|aug|famas|galil|sg55|awp|ssg08|scar20|g3sg1|mp[579]|mac10|ump45|p90|bizon|nova|mag7|sawedoff|xm1014|negev|m249)/.test(
      n,
    )
  )
    return 'long';
  if (
    /^(glock|usp|p2000|hkp2000|deagle|deserteagle|revolver|r8|p250|fiveseven|tec9|cz75|elite|dualberettas)/.test(
      n,
    )
  )
    return 'short';
  return null;
}
export const paintKey = (id: string, weapon: string | null) =>
  JSON.stringify([id, (weapon || '').toLowerCase()]);
export function readLook(key: string): Look {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null');
    if (!saved || typeof saved !== 'object') return defaults;
    const paints: Record<string, Paint> = {};
    for (const [id, value] of Object.entries(saved.paints || {})) {
      const paint = value as Paint | null;
      if (
        id.startsWith('[') &&
        paint &&
        finishes.includes(paint.finish) &&
        decals.includes(paint.decal)
      ) {
        const image =
          typeof paint.image === 'string' &&
          paint.image.length < 60000 &&
          /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(paint.image)
            ? paint.image
            : undefined;
        paints[id] = {
          finish: paint.finish,
          decal: paint.decal === 'custom' && !image ? 'none' : paint.decal,
          image,
          tint:
            typeof paint.tint === 'string' && /^#[a-f0-9]{6}$/i.test(paint.tint)
              ? paint.tint
              : undefined,
          angle: Number.isFinite(paint.angle) ? Math.max(-180, Math.min(180, paint.angle!)) : 0,
          offset: Number.isFinite(paint.offset) ? Math.max(0, Math.min(1, paint.offset!)) : 0.52,
        };
      }
    }
    const panorama =
      typeof saved.panorama === 'string' &&
      saved.panorama.length <= 900000 &&
      /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(saved.panorama)
        ? saved.panorama
        : undefined;
    return {
      panorama,
      surface: saved.surface === 'blueprint' || saved.surface === 'slate' ? saved.surface : 'sand',
      format: saved.format === 'wide' || saved.format === 'portrait' ? saved.format : 'fit',
      sky: skies.includes(saved.sky) && (saved.sky !== 'panorama' || panorama) ? saved.sky : 'studio',
      grid: saved.grid !== false,
      hud: saved.hud !== false,
      paints,
    };
  } catch {
    return defaults;
  }
}
