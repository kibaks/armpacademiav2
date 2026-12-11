import React from 'react';
import type { CourseModule } from '../types';
import './HomePage.css';

import formation from '../assets/images/formation_numerique_1789983181347.jpg';
import seminaire from '../assets/images/marches_publics_seminar_1789983166275.jpg';
import regulation from '../assets/images/expert_audit_cgpmp_1789983194702.jpg';
import experte from '../assets/images/mentor_juriste_africain_1789983212035.jpg';
import entreprise from '../assets/images/slide_foreground_2.webp';

// On Vercel, photos are resized per screen and served as AVIF or WebP (sizes allowed in vercel.json).
// Never wider than the original, so nothing is upscaled.
function responsive(src: string, widths: number[]) {
  if (!import.meta.env.PROD) return { src, srcSet: undefined };
  const url = (w: number) => `/_vercel/image?url=${encodeURIComponent(src)}&w=${w}&q=78`;
  return { src: url(widths[widths.length - 1]), srcSet: widths.map(w => `${url(w)} ${w}w`).join(', ') };
}
const HERO = responsive(formation, [640, 960, 1376]);

interface HomePageProps {
  courses: CourseModule[];
  onExploreCourses: () => void;
  onOpenPlacement: () => void;
  onOpenTutor: () => void;
  onOpenCourse: (course: CourseModule) => void;
}

// The stages of a public contract, each tied to the text that governs it and the module that teaches it.
const STAGES = [
  { step: 'Planifier', detail: 'Inscrire le besoin au plan de passation publié. Hors plan, le marché est nul.', law: 'Loi 10/010, art. 14', moduleId: 'MOD-002' },
  { step: 'Rédiger le DAO', detail: 'Publier tous les critères. Aucun critère absent du dossier ne peut éliminer une offre.', law: 'Loi 10/010, art. 21', moduleId: 'MOD-002' },
  { step: 'Ouvrir les plis', detail: 'En séance publique, devant les soumissionnaires, avec un procès-verbal signé sur place.', law: 'Loi 10/010, art. 46', moduleId: 'MOD-003' },
  { step: 'Évaluer', detail: 'Demander par écrit des justifications avant d’écarter une offre anormalement basse.', law: 'Loi 10/010, art. 49', moduleId: 'MOD-003' },
  { step: 'Obtenir l’ANO', detail: 'Au-dessus des seuils, l’avis de non-objection de la DGCMP précède toute attribution.', law: 'Décret n° 10/23', moduleId: 'MOD-003' },
  { step: 'Exécuter', detail: 'Garanties, décomptes, réceptions. Un avenant au-delà de 15 % exige un nouvel avis.', law: 'Loi 10/010, art. 66 à 74', moduleId: 'MOD-004' },
  { step: 'Contester', detail: 'Recours gracieux dans les 5 jours ouvrables, puis saisine du CRD de l’ARMP.', law: 'Loi 10/010, art. 77 à 79', moduleId: 'MOD-005' },
];

const AUDIENCES = [
  {
    title: 'Membres des cellules de passation (CGPMP)',
    text: 'Préparer le plan de passation, rédiger le DAO, conduire l’ouverture des plis et l’évaluation, puis obtenir l’avis de non-objection sans vice de procédure.',
    img: { ...responsive(seminaire, [400, 640, 960]), alt: 'Réunion de travail autour de dossiers de marchés publics' },
  },
  {
    title: 'Agents de contrôle et de régulation',
    text: 'Contrôle a priori de la DGCMP, recours devant le Comité de règlement des différends de l’ARMP, audits a posteriori et régime des sanctions.',
    img: { ...responsive(regulation, [400, 640, 960]), alt: 'Deux responsables échangent des dossiers dans un bureau officiel' },
  },
  {
    title: 'Entreprises et PME',
    text: 'Lire un dossier d’appel d’offres, monter un dossier administratif complet, se grouper et respecter les règles du contenu local.',
    img: { src: entreprise, srcSet: undefined, alt: 'Une entrepreneure consulte un module sur son téléphone' },
    cutout: true,
  },
];

const STEPS = [
  { title: 'Créez votre compte', text: 'Indiquez votre fonction et votre institution.' },
  { title: 'Lisez les modules d’initiation', text: 'Ils posent le vocabulaire et les acteurs de la commande publique.' },
  { title: 'Passez le test de niveau', text: 'Le résultat ouvre les modules adaptés à votre profil.' },
  { title: 'Suivez vos modules', text: 'Chapitres, questions au tuteur et évaluation finale. L’attestation est délivrée à partir de 70 %.' },
];

export function HomePage({ courses, onExploreCourses, onOpenPlacement, onOpenTutor, onOpenCourse }: HomePageProps) {
  const openModule = (id: string) => {
    const course = courses.find(c => c.id === id);
    if (course) onOpenCourse(course);
    else onExploreCourses();
  };

  return (
    <div className="home">
      {/* Hero: the promise on the left, a real classroom on the right. */}
      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-wrap home-hero-grid">
          <div className="home-hero-text">
            <h1 id="home-title" className="home-serif home-h1">La commande publique congolaise, apprise pas à pas.</h1>
            <p className="home-lead">
              Des formations en ligne pour celles et ceux qui préparent, contrôlent ou remportent les marchés publics. Chaque module s’appuie sur la Loi n° 10/010 et ses décrets d’application.
            </p>
            <div className="home-actions">
              <button type="button" className="home-btn home-btn-primary" onClick={onExploreCourses}>Voir les formations</button>
              <button type="button" className="home-btn home-btn-quiet" onClick={onOpenPlacement}>Évaluer mon niveau</button>
            </div>
            <p className="home-note">{courses.length} modules en ligne. Attestation pédagogique après réussite de l’évaluation finale.</p>
          </div>
          <div className="home-hero-media">
            <img
              src={HERO.src}
              srcSet={HERO.srcSet}
              sizes="(min-width: 1024px) 640px, 100vw"
              width={1376}
              height={768}
              alt="Agents publics en formation devant un écran de cours"
              fetchPriority="high"
              decoding="async"
            />
          </div>
        </div>
        <div className="home-flag" aria-hidden="true" />
      </section>

      {/* Who it is for */}
      <section className="home-section" aria-labelledby="home-audiences">
        <div className="home-wrap">
          <h2 id="home-audiences" className="home-serif home-h2">Trois métiers, un même cadre légal</h2>
          <div className="home-audiences">
            {AUDIENCES.map(a => (
              <article key={a.title} className="home-audience">
                <div className={`home-audience-media${a.cutout ? ' is-cutout' : ''}`}>
                  <img src={a.img.src} srcSet={a.img.srcSet} sizes="(min-width: 1024px) 380px, (min-width: 640px) 50vw, 100vw" width={1376} height={768} alt={a.img.alt} loading="lazy" decoding="async" />
                </div>
                <h3 className="home-h3">{a.title}</h3>
                <p className="home-body">{a.text}</p>
              </article>
            ))}
          </div>
          <button type="button" className="home-link" onClick={onExploreCourses}>Parcourir le catalogue des {courses.length} modules</button>
        </div>
      </section>

      {/* The memorable part: the life of a contract, stage by stage. */}
      <section className="home-route" aria-labelledby="home-route-title">
        <div className="home-wrap">
          <h2 id="home-route-title" className="home-serif home-h2 home-on-dark">Le parcours d’un marché, de la planification au recours</h2>
          <p className="home-lead home-on-dark-muted">Chaque étape renvoie au texte qui la régit et au module qui l’enseigne.</p>
          <ol className="home-stages">
            {STAGES.map((s, i) => (
              <li key={s.step} className="home-stage">
                <button type="button" className="home-stage-btn" onClick={() => openModule(s.moduleId)}>
                  <span className="home-stage-num" aria-hidden="true">{i + 1}</span>
                  <span className="home-stage-title">{s.step}</span>
                  <span className="home-stage-detail">{s.detail}</span>
                  <span className="home-stage-law">{s.law}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* How a training unfolds */}
      <section className="home-section" aria-labelledby="home-steps">
        <div className="home-wrap">
          <h2 id="home-steps" className="home-serif home-h2">Comment se déroule une formation</h2>
          <ol className="home-steps">
            {STEPS.map((s, i) => (
              <li key={s.title} className="home-step">
                <span className="home-step-num" aria-hidden="true">{i + 1}</span>
                <h3 className="home-h3">{s.title}</h3>
                <p className="home-body">{s.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Local content */}
      <section className="home-section home-tint" aria-labelledby="home-local">
        <div className="home-wrap home-split">
          <div>
            <h2 id="home-local" className="home-serif home-h2">Contenu local : ce que la loi réserve aux entreprises congolaises</h2>
            <p className="home-body home-measure">
              La Loi n° 17/001 réserve la sous-traitance aux entreprises à capitaux majoritairement congolais, munies de l’attestation de l’ARSP. La Loi n° 10/010 accorde en plus une marge de préférence nationale lors de l’évaluation financière.
            </p>
            <button type="button" className="home-btn home-btn-primary" onClick={() => openModule('MOD-028')}>Ouvrir le module Contenu local</button>
          </div>
          <dl className="home-facts">
            <div><dt>51 %</dt><dd>du capital détenu par des Congolais pour accéder à la sous-traitance réservée</dd></div>
            <div><dt>15 à 20 %</dt><dd>de marge de préférence nationale à l’évaluation des offres</dd></div>
            <div><dt>ARSP</dt><dd>attestation obligatoire : sans elle, le contrat de sous-traitance est nul</dd></div>
          </dl>
        </div>
      </section>

      {/* Closing */}
      <section className="home-section" aria-labelledby="home-close">
        <div className="home-wrap home-close">
          <img {...responsive(experte, [400, 640])} sizes="(min-width: 1024px) 320px, 60vw" width={1024} height={1024} alt="Juriste spécialiste des marchés publics à son bureau" loading="lazy" decoding="async" className="home-close-img" />
          <div>
            <h2 id="home-close" className="home-serif home-h2">Des cas tirés des marchés réels, validés par la DFAT</h2>
            <p className="home-body home-measure">
              Les modules sont conçus avec la Direction de la formation et des appuis techniques de l’ARMP, à partir de situations rencontrées dans les ministères, les provinces et les régies financières. Une question sur un article ? Le tuteur répond en citant le chapitre concerné.
            </p>
            <div className="home-actions">
              <button type="button" className="home-btn home-btn-primary" onClick={onOpenPlacement}>Évaluer mon niveau</button>
              <button type="button" className="home-btn home-btn-quiet" onClick={onOpenTutor}>Poser une question au tuteur</button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
