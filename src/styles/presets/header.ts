import { BREAKPOINTS, mediaDown } from '@/constants/ui';
import { UI_SIZES } from '@/constants/ui/sizes';
import { BUTTON_STYLES } from '@/styles/presets/buttons';

/** Shared header shell, profile, menu, drawer and toolbar contracts. */
export const HEADER_ROOT_SX = { flexShrink: 0 } as const;
export const HEADER_PROFILE_SX = {
  display: 'flex',
  justifyContent: 'space-between',
  minWidth: 0,
  [mediaDown(BREAKPOINTS.headerCompact)]: {
    justifyContent: 'flex-start',
    flex: '1 1 0%',
  },
} as const;
export const HEADER_PROFILE_AVATAR_SX = {
  width: UI_SIZES.iconLarge,
  height: UI_SIZES.iconLarge,
  flexShrink: 0,
  fontSize: '0.8rem',
  fontWeight: 600,
} as const;
export const HEADER_PROFILE_NAME_SX = {
  minWidth: 0,
  maxWidth: { xs: 120, sm: 180 },
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  textAlign: 'left',
  fontSize: '0.8rem',
  lineHeight: 1.2,
} as const;
export const HEADER_PROFILE_BUTTON_SX = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-start',
  gap: 1,
  minWidth: 0,
  maxWidth: '100%',
  whiteSpace: 'normal',
  textTransform: 'none',
  textAlign: 'left',
  overflowWrap: 'anywhere',
} as const;
export const HEADER_MENU_ICON_SX = { fontSize: UI_SIZES.iconLarge } as const;
export const HEADER_DRAWER_PAPER_SX = { height: 'auto' } as const;
export const HEADER_DRAWER_NAV_SX = {
  display: 'flex',
  flexDirection: 'column',
  width: 220,
} as const;
export const HEADER_DRAWER_NAV_BUTTON_SX = BUTTON_STYLES.navigation;
export const HEADER_TOOLBAR_SX = {
  display: 'flex',
  justifyContent: 'space-between',
  paddingBottom: '20px',
  [mediaDown(BREAKPOINTS.headerCompact)]: {
    display: 'flex',
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'flex-start',
  },
} as const;
