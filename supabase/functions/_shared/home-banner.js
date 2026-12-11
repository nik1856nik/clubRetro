export const defaultHomeBanner = {
  enabled: false,
  artworkUrl: null,
  campaignLabel: '',
  title: '',
  linkType: 'jersey',
  jerseySlug: '',
  dealJerseySlugs: [],
  filterId: null,
  buttonText: 'View Jersey',
  buttonPosition: 'below-title',
  logoHoldSeconds: 3,
  fadeDurationMs: 700,
};

export const homepageDealQuery = { deal: 'homepage' };

export function bannerWithoutJersey(banner, slug) {
  if (!banner || (banner.jerseySlug !== slug && !banner.dealJerseySlugs.includes(slug))) return banner;
  return {
    ...banner,
    jerseySlug: banner.jerseySlug === slug ? '' : banner.jerseySlug,
    dealJerseySlugs: banner.dealJerseySlugs.filter((selected) => selected !== slug),
  };
}

export const bannerLabelLimit = 48;
export const bannerTitleLimit = 60;
export const bannerButtonTextLimit = 36;
export const bannerButtonPositions = {
  'below-title': 'Below title',
  'above-title': 'Above title',
  'top-left': 'Top left',
  'top-center': 'Top center',
  'top-right': 'Top right',
  'bottom-left': 'Bottom left',
  'bottom-center': 'Bottom center',
  'bottom-right': 'Bottom right',
};
export const maxBannerTimerMs = 2_147_483_647;
