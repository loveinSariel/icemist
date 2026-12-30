import { DEFAULT_COLORS, createDefaultState } from '../config.js';
import { state } from './state.js';

const CSS_MAP = {
  primaryBg: '--primary-bg', secondaryBg: '--secondary-bg', accent: '--accent',
  accentDeep: '--accent-deep', icon: '--icon-color', textPrimary: '--text-primary',
  textSecondary: '--text-secondary', sentBubble: '--sent-bubble', sentText: '--sent-text',
  receivedBubble: '--received-bubble', receivedText: '--received-text',
  announcementBg: '--announcement-bg', coupleCardBg: '--couple-card-bg',
  tileBg: '--tile-bg', tileBorder: '--tile-border',
  featureHeaderBg: '--feature-header-bg', chatHeaderBg: '--chat-header-bg', pageCardBg: '--page-card-bg',
  inputBg: '--input-bg', actionBarBg: '--action-bar-bg',
  momentsCardBg: '--moments-card-bg', gameCardBg: '--game-card-bg',
  settingsCardBg: '--settings-card-bg', dialogBg: '--dialog-bg',
  selectedBg: '--selected-bg', placeholder: '--placeholder-color',
  timestamp: '--timestamp-color', linkColor: '--link-color',
  divider: '--divider-color', badgeBg: '--badge-bg', badgeText: '--badge-text'
};

// Couple-card identity belongs to the card itself, not to a theme preset.
// Exclude these fields from saved schemes and preserve the live values when
// applying legacy schemes that may still contain stale copies of them.
const COUPLE_CARD_IDENTITY_KEYS = [
  'coupleCardPartnerName',
  'coupleCardMyName',
  'coupleCardPartnerAvatar',
  'coupleCardMyAvatar',
  'coupleCardContentCustomized'
];

function withoutCoupleCardIdentity(appearance) {
  const result = structuredClone(appearance || {});
  for (const key of COUPLE_CARD_IDENTITY_KEYS) delete result[key];
  return result;
}

function preserveCoupleCardIdentity(nextAppearance, currentAppearance) {
  const result = structuredClone(nextAppearance || {});
  for (const key of COUPLE_CARD_IDENTITY_KEYS) {
    if (Object.prototype.hasOwnProperty.call(currentAppearance || {}, key)) {
      result[key] = currentAppearance[key];
    }
  }
  return result;
}

export function applyAppearance(appearance = state.get('appearance')) {
  const root = document.documentElement;
  const colors = { ...DEFAULT_COLORS, ...(appearance?.colors || {}) };
  for (const [key, cssName] of Object.entries(CSS_MAP)) {
    const value = colors[key];
    if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) root.style.setProperty(cssName, value);
  }
  if (Number.isFinite(Number(appearance?.fontSize))) root.style.setProperty('--font-size', `${Math.min(24, Math.max(14, Number(appearance.fontSize)))}px`);
  const fonts = {
    system: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", sans-serif',
    serif: '"Noto Serif SC", "Songti SC", STSong, "Noto Serif CJK SC", serif',
    milk: '"Noto Serif SC", "Songti SC", STSong, "Noto Serif CJK SC", serif',
    rounded: '"Arial Rounded MT Bold", "PingFang SC", sans-serif'
  };
  root.style.setProperty('--app-font-family', fonts[appearance?.fontFamily] || fonts.system);
  root.style.setProperty('--message-font-family', fonts[appearance?.fontFamily] || fonts.system);
  root.dataset.bubbleStyle = ['glass', 'solid', 'soft'].includes(appearance?.bubbleStyle) ? appearance.bubbleStyle : 'glass';
  const avatarSize = Math.max(24, Math.min(48, Number(appearance?.chatAvatarSize) || 40));
  const avatarRadius = Math.max(0, Math.min(24, Number(appearance?.chatAvatarCornerRadius ?? 8)));
  root.style.setProperty('--chat-avatar-size', `${avatarSize}px`);
  root.style.setProperty('--chat-avatar-radius', appearance?.chatAvatarShape === 'square' ? `${avatarRadius}px` : '50%');
  root.style.setProperty('--chat-avatar-align', ({ top: 'flex-start', center: 'center', bottom: 'flex-end' })[appearance?.chatAvatarAlign] || 'flex-start');
  const mode = ['solid', 'gradient', 'image'].includes(appearance?.backgroundMode) ? appearance.backgroundMode : 'solid';
  root.dataset.backgroundMode = mode;
  const a = /^#[0-9a-f]{6}$/i.test(appearance?.gradientA || '') ? appearance.gradientA : '#d0f2f3';
  const b = /^#[0-9a-f]{6}$/i.test(appearance?.gradientB || '') ? appearance.gradientB : '#e5f7f5';
  root.style.setProperty('--custom-gradient', `linear-gradient(145deg, ${a}, ${b})`);
  if (mode === 'image' && appearance?.backgroundImage) root.style.setProperty('--custom-background-image', `url(\"${appearance.backgroundImage}\")`);
  else root.style.removeProperty('--custom-background-image');
  const imageVars = {
    '--chat-background-image': appearance?.chatBackgroundImage,
    '--couple-card-background-image': appearance?.coupleCardBackgroundImage,
    '--sent-bubble-image': appearance?.sentBubbleImage,
    '--received-bubble-image': appearance?.receivedBubbleImage
  };
  for (const [name, value] of Object.entries(imageVars)) {
    if (typeof value === 'string' && value.startsWith('data:image/')) root.style.setProperty(name, `url("${value}")`);
    else root.style.removeProperty(name);
  }
  if (/^#[0-9a-f]{6}$/i.test(appearance?.coupleCardBackgroundColor || '')) {
    const cardColor = appearance.coupleCardBackgroundColor;
    // Keep the tint translucent so a user-uploaded photo remains visible beneath it.
    root.style.setProperty('--couple-card-color-start', `color-mix(in srgb, ${cardColor} 62%, transparent)`);
    root.style.setProperty('--couple-card-color-end', `color-mix(in srgb, ${cardColor} 48%, transparent)`);
  } else {
    root.style.removeProperty('--couple-card-color-start');
    root.style.removeProperty('--couple-card-color-end');
  }
  const frameTargets = [
    { selector: '#moments-avatar', value: appearance?.myAvatarFrame },
    { selector: '#chat-partner-avatar', value: appearance?.partnerAvatarFrame }
  ];
  for (const { selector, value } of frameTargets) {
    const frame = ['mint', 'gold', 'flower'].includes(value) ? value : 'none';
    document.querySelectorAll(selector).forEach(node => {
      node.classList.remove('avatar-frame-mint', 'avatar-frame-gold', 'avatar-frame-flower');
      if (frame !== 'none') node.classList.add(`avatar-frame-${frame}`);
    });
  }
}

export function isValidHex(value) { return /^#[0-9a-f]{6}$/i.test(String(value || '').trim()); }

export async function saveThemeScheme(name) {
  const cleanName = String(name || '').trim();
  if (!cleanName) throw new Error('请先填写方案名称。');
  const appearance = withoutCoupleCardIdentity(state.get('appearance'));
  const id = `theme-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await state.update(draft => {
    draft.themeSchemes.push({ id, name: cleanName, isDefault: false, appearance });
  });
  return id;
}

export async function applyThemeScheme(id) {
  const scheme = state.get('themeSchemes').find(item => item.id === id);
  if (!scheme) throw new Error('没有找到这套外观方案。');
  const currentAppearance = state.get('appearance');
  const schemeAppearance = scheme.isDefault || !scheme.appearance
    ? structuredClone(createDefaultState().appearance)
    : structuredClone(scheme.appearance);
  const appearance = preserveCoupleCardIdentity(schemeAppearance, currentAppearance);
  await state.update(draft => { draft.appearance = appearance; });
  applyAppearance(appearance);
}

export async function deleteThemeScheme(id) {
  const item = state.get('themeSchemes').find(scheme => scheme.id === id);
  if (!item || item.isDefault) throw new Error('默认青色方案不能删除。');
  await state.update(draft => { draft.themeSchemes = draft.themeSchemes.filter(scheme => scheme.id !== id); });
}

export async function renameThemeScheme(id, name) {
  const cleanName = String(name || '').trim();
  if (!cleanName) throw new Error('方案名称不能为空。');
  const item = state.get('themeSchemes').find(scheme => scheme.id === id);
  if (!item || item.isDefault) throw new Error('默认方案不能重命名。');
  await state.update(draft => { const target = draft.themeSchemes.find(scheme => scheme.id === id); target.name = cleanName; });
}

