import type { TutorLanguage } from './tutorLanguages.js';

/** Plain French source makes the local translation easier to understand. */
export function tutorPlainLanguagePolicy(language?: TutorLanguage): string {
  const labels = {ln:'lingala courant de Kinshasa',sw:'swahili courant de RDC',kg:'kituba courant du Bandundu',lua:'tshiluba courant de RDC'};
  if (!language || language === 'fr' || !Object.hasOwn(labels,language)) return '';
  return `Source destinée au ${labels[language]} : reste en français ici, la traduction est séparée. Utilise des phrases courtes, une idée par phrase, des mots du quotidien et un ton oral respectueux. Deux phrases pour une définition, sans exemple non demandé. Une explication conserve les précisions indispensables. Allège les tournures, mais conserve les termes techniques et les sigles exacts du cours ARMP, suivis d’une explication simple. Aucun argot ou accent imité. Reprends fidèlement la définition fournie ; aucun synonyme approximatif. Conserve toutes les conditions, exceptions, noms, nombres et références utiles des documents fournis. La simplification ne change ni les faits ni le sens juridique. Un exemple reste explicitement fictif. Ne supprime aucune information nécessaire pour raccourcir.`;
}
