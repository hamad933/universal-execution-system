/** W04 Portfolio — localized Product copy for the surface-local navigation. */
export type PortfolioLocale='en'|'ar';
const COPY={
 en:{savedViews:'Saved views',curatedViews:'Curated views',curatedHint:'Curated views filter the reference index; they do not create or redefine official groups.',vAll:'All references',vEvidence:'Evidence references',vMastery:'Mastery references',vProject:'Project references',vUnresolved:'Source unavailable',navLabel:'Portfolio saved views',colIndexReference:'Reference',colIndexState:'Source state'},
 ar:{savedViews:'العروض المحفوظة',curatedViews:'العروض المُنتقاة',curatedHint:'العروض المُنتقاة ترشّح فهرس المراجع فقط؛ ولا تنشئ المجموعات الرسمية أو تعيد تعريفها.',vAll:'كل المراجع',vEvidence:'مراجع الأدلة',vMastery:'مراجع الإتقان',vProject:'مراجع المشاريع',vUnresolved:'المصدر غير متاح',navLabel:'العروض المحفوظة للمحفظة',colIndexReference:'المرجع',colIndexState:'حالة المصدر'}
} as const;
export function portfolioLocale():PortfolioLocale{return typeof document!=='undefined'&&String(document.documentElement?.lang||'').toLowerCase().startsWith('ar')?'ar':'en';}
export function portfolioCopy():(typeof COPY)['en']{return COPY[portfolioLocale()] as (typeof COPY)['en'];}
export default portfolioCopy;
