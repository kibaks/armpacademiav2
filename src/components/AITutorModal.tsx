import { TUTOR_LANGUAGES, tutorLanguage, stripNationalArmpFooter, normalizeNationalSpeech, nationalVoiceAvailable, type TutorLanguage } from '../../shared/tutorLanguages';
import { ReferenceExplanationStage } from './ReferenceExplanationStage';
import { synthesizeVoiceNote } from '../utils/synthesizeVoiceNote';
import { tutorHistoryForStorage, tutorAudioMime } from '../../shared/tutorVoice';
import { DEFAULT_TUTOR_PRESENTATION, normalizeTutorPresentation } from '../../shared/tutorPresentation';
import './TutorStudio.css';
import { authenticatedFetch } from '../lib/adminApi';
import React, { useState, useRef, useEffect } from 'react';
import { peekLevelSettings, levelLabel } from '../utils/levelSettings';
import {
  X,
  Send,
  User,
  Sparkles,
  Copy,
  Check,
  Scale,
  HelpCircle,
  Loader2,
  Mic,
  MicOff,
  Phone,
  Video,
  Image as ImageIcon,
  PhoneOff,
  VideoOff,
  Volume2,
  VolumeX,
  Pause,
  Play,
  Camera,
  Waves,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Award,
  BookOpen,
  MessageSquarePlus,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Sliders,
  Settings,
  GraduationCap
} from 'lucide-react';
import { ChatMessage, UserProfile } from '../types';
import { saveTutorHistoryToFirestore, fetchTutorHistoryFromFirestore } from '../firebase';
import { speechService, VoicePersona } from '../utils/speechService';
import { avatarExpressionEngine } from '../utils/avatarExpressionEngine';
import type { AvatarEmotion } from '../workers/avatarExpressionWorker';
import { AishaAvatar } from './AishaAvatar';
import { TutorVideoPlayer } from './TutorVideoPlayer';
import { useTutorVideoReply } from '../utils/useTutorVideoReply';

// Rendu Markdown enrichi : gras, listes, citations juridiques, tableaux et blocs Question
const renderMarkdown = (text: string) => {
  const lines = text.split('\n');
  const out: React.ReactNode[] = [];
  let tableRows: string[][] = [];
  let inTable = false;

  const renderInline = (t: string): React.ReactNode => {
    const parts = t.split(/(\*\*.*?\*\*|\*[^*]+\*)/g);
    return parts.map((part, i) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return (
          <strong key={i} className="font-extrabold text-slate-900 dark:text-white">
            {part.slice(2, -2)}
          </strong>
        );
      }
      if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
        return (
          <em key={i} className="italic text-blue-700 dark:text-blue-300">
            {part.slice(1, -1)}
          </em>
        );
      }
      if (part.startsWith('>')) {
        return (
          <em key={i} className="text-slate-600 dark:text-slate-300">
            {part}
          </em>
        );
      }
      return <span key={i}>{part}</span>;
    });
  };

  const flushTable = () => {
    if (tableRows.length > 0) {
      const header = tableRows[0];
      const body = tableRows.slice(1).filter((r) => !r.every((c) => /^[-:]+$/.test(c.trim())));
      out.push(
        <div
          key={`tbl-${out.length}`}
          className="my-3 overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700"
        >
          <table className="min-w-full text-[12px] border-collapse">
            <thead className="bg-slate-900 text-white">
              <tr>
                {header.map((h, i) => (
                  <th key={i} className="px-3 py-2 text-left font-black whitespace-nowrap">
                    {h.trim()}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="bg-white dark:bg-slate-800">
              {body.map((r, ri) => (
                <tr
                  key={ri}
                  className={
                    ri % 2 === 0
                      ? 'bg-white dark:bg-slate-800'
                      : 'bg-slate-50 dark:bg-slate-800/60'
                  }
                >
                  {r.map((c, ci) => (
                    <td
                      key={ci}
                      className="px-3 py-2 border-t border-slate-100 dark:border-slate-700"
                    >
                      {renderInline(c.trim())}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      tableRows = [];
      inTable = false;
    }
  };

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      const cells = trimmed.slice(1, -1).split('|');
      if (cells.every((c) => /^\s*[-:]+\s*$/.test(c))) {
        tableRows.push(cells);
        inTable = true;
        return;
      }
      if (inTable || (tableRows.length === 0 && lines[idx + 1]?.includes('---'))) {
        inTable = true;
        tableRows.push(cells);
        return;
      }
    }
    if (inTable) flushTable();
    if (!trimmed) {
      out.push(<div key={idx} className="h-1.5" />);
      return;
    }
    if (trimmed.startsWith('>')) {
      out.push(
        <blockquote
          key={idx}
          className="border-l-4 border-blue-500 pl-3 py-2 my-2 bg-blue-50/80 dark:bg-blue-950/30 rounded-r-xl text-[13px] leading-relaxed"
        >
          {renderInline(trimmed.replace(/^>\s*/, ''))}
        </blockquote>
      );
      return;
    }
    if (/^[-*]\s+/.test(trimmed)) {
      out.push(
        <div key={idx} className="flex gap-2 ml-2 my-1 text-[13px] leading-relaxed">
          <span className="text-blue-600 dark:text-blue-400 font-bold mt-0.5">•</span>
          <span className="flex-1">{renderInline(trimmed.replace(/^[-*]\s+/, ''))}</span>
        </div>
      );
      return;
    }
    if (/^\d+\.\s+/.test(trimmed)) {
      const m = trimmed.match(/^(\d+)\.\s+(.*)/);
      out.push(
        <div key={idx} className="flex gap-2 ml-2 my-1 text-[13px] leading-relaxed">
          <span className="font-black text-blue-600 dark:text-blue-400">{m![1]}.</span>
          <span className="flex-1">{renderInline(m![2])}</span>
        </div>
      );
      return;
    }
    if (trimmed.startsWith('**Question')) {
      out.push(
        <div
          key={idx}
          className="mt-3 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 text-[13px] text-amber-950 dark:text-amber-100"
        >
          {renderInline(line)}
        </div>
      );
      return;
    }
    out.push(
      <p key={idx} className="my-1.5 text-[13px] leading-relaxed">
        {renderInline(line)}
      </p>
    );
  });
  if (inTable) flushTable();
  return <>{out}</>;
};

export interface InteractiveQuizData {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  legalRef: string;
}

interface AITutorModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentProfile: UserProfile;
  learningContext?: {
    lastCourseTitle: string;
    lastCourseCode: string;
    lastCourseCategory: string;
    lastCourseProgress: number;
    recentTitles: string;
    overallProgress: number;
    lastCourseExcerpt?: string;
    lastCourseLessons?: string;
  } | null;
  initialQuestion?: string | null;
  onClearInitialQuestion?: () => void;
  initialAction?: 'chat' | 'call' | 'video' | 'voice' | null;
  initialTutor?: VoicePersona | null;
  onClearInitialAction?: () => void;
}

type QACategoryId =
  | 'essentiels'
  | 'ppm_seuils'
  | 'dao_plis'
  | 'controle_gre'
  | 'recours_crd'
  | 'contenu_local'
  | 'quiz_cas';

const QA_CATEGORIES: Array<{
  id: QACategoryId;
  label: string;
  badge: string;
  questions: string[];
}> = [
  {
    id: 'essentiels',
    label: 'Questions Fréquentes',
    badge: '🔥',
    questions: [
      'Quand dois-je demander une autorisation avant de signer un grand marché ?',
      "Comment contester une décision si je m'estime lésé ?",
      'Que doit contenir le dossier que je donne aux entreprises ?',
      'Quelles sont les étapes clés de la passation d’un marché public ?',
      'Quelle est la différence des rôles entre CGPMP, DGCMP et ARMP ?'
    ]
  },
  {
    id: 'ppm_seuils',
    label: 'PPM & Seuils',
    badge: '📋',
    questions: [
      'Quelles sont les règles de préparation et de publication du PPM dans le manuel de 2023 ?',
      'Comment éviter le piège du fractionnement ou saucissonnage ?',
      'Quelle est la différence entre allotissement régulier et fractionnement illicite ?',
      'Quels sont les principes fondamentaux de la Loi n° 10/010 ?'
    ]
  },
  {
    id: 'dao_plis',
    label: 'DAO & Évaluation',
    badge: '📄',
    questions: [
      'Quelles sont les pièces constitutives d’un Dossier d’Appel d’Offres (DAO Type) ?',
      'Comment se déroule la séance publique d’ouverture des plis ?',
      'Comment traiter une offre financière jugée anormalement basse ?',
      'Comment recruter un consultant pour des prestations intellectuelles (TDR et DP) ?'
    ]
  },
  {
    id: 'controle_gre',
    label: 'Contrôle & Gré à gré',
    badge: '🚦',
    questions: [
      'Dans quels cas l’Avis de Non-Objection (ANO) de la DGCMP est-il obligatoire ?',
      'Quelles sont les conditions légales pour passer un marché de gré à gré ?',
      'Quelles sont les règles et plafonds à respecter avant de signer un avenant ?',
      'Quelles sont les différentes garanties et cautions bancaires exigées ?'
    ]
  },
  {
    id: 'recours_crd',
    label: 'Recours & Contentieux',
    badge: '⚖️',
    questions: [
      'Quels sont les délais exacts du recours gracieux préalable ?',
      'Comment saisir le Comité de Règlement des Différends (CRD) et quel est son effet suspensif ?',
      'Quelles sanctions l’ARMP peut-elle infliger en cas de fraude ou conflit d’intérêts ?'
    ]
  },
  {
    id: 'contenu_local',
    label: 'Contenu Local & Exécution',
    badge: '🇨🇩',
    questions: [
      'Comment distinguer la préférence nationale et les règles de contenu local applicables ?',
      'Que faire face à un fournisseur en retard ou défaillant pendant l’exécution ?',
      'Comment fonctionnent les pénalités de retard et la réception provisoire/définitive ?'
    ]
  },
  {
    id: 'quiz_cas',
    label: 'Quiz & Cas Pratiques',
    badge: '🎯',
    questions: [
      'Lance-moi un Quiz interactif Q/R sur mon cours',
      'Donne-moi un cas pratique sur le fractionnement et les seuils',
      'Simule un cas pratique de recours devant le CRD de l’ARMP',
      'Teste mes connaissances sur le contrôle a priori DGCMP'
    ]
  }
];

export interface VirtualTutorProfile {
  id: VoicePersona;
  name: string;
  title: string;
  specialty: string;
  badge: string;
  voiceLabel: string;
  desc: string;
  accentColor: string;
  greeting: (firstName: string) => string;
}

export const VIRTUAL_TUTORS: VirtualTutorProfile[] = [{
  id: 'vivienne', name: 'Aïsha',
  title: 'Tutrice pédagogique en marchés publics',
  specialty: 'Comprendre les cours et appliquer les procédures',
  badge: 'Tutrice virtuelle', voiceLabel: 'Voix française',
  desc: 'Des explications précises, adaptées à votre cours', accentColor: 'from-blue-600 to-indigo-700',
  greeting: () => 'Bonjour, je suis Aïsha, votre tutrice. Quelle notion du cours souhaitez-vous éclaircir ?'
}];

const VOICE_OPTIONS: Array<{ id: VoicePersona; label: string; desc: string }> = VIRTUAL_TUTORS.map((t) => ({
  id: t.id,
  label: `${t.name} (${t.voiceLabel.split('•')[0].trim()})`,
  desc: t.specialty
}));

// Convertit un Blob en data URL base64 pour l'envoi multimodal au serveur
const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });

type MediaAttachment = {
  type: 'image' | 'video' | 'audio';
  url: string;
  name?: string;
  duration?: string;
  audioBase64?: string;
  mimeType?: string;
  transcriptText?: string;
  pendingUpload?: boolean;
};

type EnhancedMessage = ChatMessage & {
  language?: TutorLanguage;
  sourceReply?: string;
  sourceText?: string;
  media?: MediaAttachment;
  isVoice?: boolean;
  suggestedFollowUps?: string[];
  interactiveQuiz?: InteractiveQuizData;
  selectedQuizOption?: number;
};

export const AITutorModal: React.FC<AITutorModalProps> = ({
  isOpen,
  onClose,
  currentProfile,
  learningContext,
  initialQuestion,
  onClearInitialQuestion,
  initialAction,
  initialTutor,
  onClearInitialAction
}) => {
  const buildWelcomeMessage = (): EnhancedMessage => {
    const firstName = currentProfile.name ? currentProfile.name.split(' ')[0] : 'cher collègue';
    return {
      id: 'init-1',
      sender: 'tuteur',
      text: `**Bonjour ${firstName}.**\n\nJe peux clarifier votre cours, expliquer une règle ou vous proposer un exercice. Que souhaitez-vous travailler ?`,
      timestamp: 'À l’instant',
      sources: [],
      suggestedFollowUps: [
        'Quand dois-je demander une autorisation avant de signer un grand marché ?',
        "Comment contester une décision si je m'estime lésé ?",
        'Lance-moi un Quiz interactif Q/R sur mon cours'
      ]
    };
  };

  const storageKey = `armp_tutor_history_${currentProfile.id || currentProfile.role}`;

  const [messages, setMessages] = useState<EnhancedMessage[]>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed.map(message => message.id === 'init-1' ? buildWelcomeMessage() : message);
      }
    } catch {}
    return [buildWelcomeMessage()];
  });

  const [activeCategory, setActiveCategory] = useState<QACategoryId>('essentiels');
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [spokenSubtitle, setSpokenSubtitle] = useState<string>('');
  const [activeSpeakingMsgId, setActiveSpeakingMsgId] = useState<string | null>(null);
  const [detectedSpeechEmotion, setDetectedSpeechEmotion] = useState<AvatarEmotion>('smiling');
  const [presentation, setPresentation] = useState(DEFAULT_TUTOR_PRESENTATION);
  const [isListening, setIsListening] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isCallActive, setIsCallActive] = useState(false);
  const [isVideoCallActive, setIsVideoCallActive] = useState(false);
  const [callSeconds, setCallSeconds] = useState(0);
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [hasCameraStream, setHasCameraStream] = useState(false);
  const [previewMedia, setPreviewMedia] = useState<MediaAttachment | null>(null);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [liveVoiceTranscript, setLiveVoiceTranscript] = useState('');
  const [showAssistedVoiceBox, setShowAssistedVoiceBox] = useState(false);
  const [assistedVoiceText, setAssistedVoiceText] = useState('');
  const [inCallQuestionText, setInCallQuestionText] = useState('');
  const [isCallConnecting, setIsCallConnecting] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [language, setLanguage] = useState<TutorLanguage>('fr');
  const [inputLanguage, setInputLanguage] = useState<TutorLanguage>('fr');
  const [isTutorWarming, setIsTutorWarming] = useState(false);
  const [nationalCapabilities, setNationalCapabilities] = useState<{ translation: string[]; speech: string[]; consistentVoice: boolean }>({ translation: [], speech: [], consistentVoice: false });
  const [selectedVoice, setSelectedVoice] = useState<VoicePersona>(() => speechService.getVoicePersona());
  const [voiceMode, setVoiceMode] = useState(() => speechService.getVoiceMode());
  const [isVoiceLoading, setIsVoiceLoading] = useState(false);
  const userChangedAutoSpeak = useRef(false);
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const controller = new AbortController();
    fetch('/api/tutor/languages', { signal: controller.signal }).then(response => response.ok ? response.json() : null).then(data => { if (active && data) setNationalCapabilities({ consistentVoice: data.consistentVoice === true, translation: Array.isArray(data.translation) ? data.translation : [], speech: Array.isArray(data.speech) ? data.speech : [] }); }).catch(() => {});
    speechService.loadVoiceModeDefault().then(mode => { if (active) setVoiceMode(mode); });
    fetch('/api/tutor/presentation', { signal: controller.signal }).then(r => r.ok ? r.json() : null).then(data => {
      if (!active || !data) return;
      const settings = normalizeTutorPresentation(data);
      setPresentation(settings);
      if (!userChangedAutoSpeak.current) setAutoSpeak(settings.autoSpeak);
    }).catch(() => {});
    return () => { active = false; controller.abort(); };
  }, [isOpen]);
  const activeTutor = VIRTUAL_TUTORS.find((t) => t.id === selectedVoice) || VIRTUAL_TUTORS[0];
  const [explanationMessageId,setExplanationMessageId] = useState<string | undefined>(undefined);
  const explanationRunRef = useRef(0);
  const [explanationVideoProgress,setExplanationVideoProgress] = useState<number | undefined>(undefined);
  const tutorVideo = useTutorVideoReply(selectedVoice, isOpen, currentProfile.id);
  const [tutorSpeed, setTutorSpeed] = useState<number>(0.95);
  const [showStudioStage, setShowStudioStage] = useState<boolean>(true);
  const [toastNotice, setToastNotice] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    dialog?.focus();
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); speechService.stop(); onClose(); return; }
      if (event.key !== 'Tab' || !dialog) return;
      const nodes = [...dialog.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), summary, [tabindex="0"]')].filter(node => node.getClientRects().length > 0);
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (!first) { event.preventDefault(); return; }
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog)) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', keyboard);
    return () => { document.removeEventListener('keydown', keyboard); previous?.focus(); };
  }, [isOpen, onClose]);

  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileImageRef = useRef<HTMLInputElement>(null);
  const fileVideoRef = useRef<HTMLInputElement>(null);
  const fileAudioRef = useRef<HTMLInputElement>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recordingLimitRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const captureGenerationRef = useRef(0);
  const capturePendingRef = useRef(false);
  const modalOpenRef = useRef(isOpen);
  modalOpenRef.current = isOpen;
  const recognitionRef = useRef<any>(null);
  const voiceRecordRecognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordActionRef = useRef<'send' | 'preview' | 'cancel'>('send');
  const liveTranscriptRef = useRef<string>('');
  const recordingTimerRef = useRef<any>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const callGreetingTimerRef = useRef<any>(null);
  const handledInitialQuestionRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      captureGenerationRef.current++;
      recordActionRef.current = 'cancel';
      if (recordingLimitRef.current) clearTimeout(recordingLimitRef.current);
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      if (mediaRecorderRef.current?.state === 'recording') mediaRecorderRef.current.stop();
      recordingStreamRef.current?.getTracks().forEach(track => track.stop());
      recordingStreamRef.current = null;
      setIsRecordingVoice(false);
    }
  }, [isOpen]);

  const showNotice = (msg: string) => {
    setToastNotice(msg);
    setTimeout(() => setToastNotice(null), 3500);
  };

  // Synchronise avec Firestore à l'ouverture ou au changement de profil
  useEffect(() => {
    let mounted = true;
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0 && mounted) {
          setMessages(parsed);
        }
      } else if (mounted) {
        setMessages([buildWelcomeMessage()]);
      }
    } catch {}

    if (currentProfile.id) {
      fetchTutorHistoryFromFirestore(currentProfile.id)
        .then((remoteMsgs) => {
          if (mounted && Array.isArray(remoteMsgs) && remoteMsgs.length > 0) {
            setMessages(remoteMsgs.map(message => message.id === 'init-1' ? buildWelcomeMessage() : message));
            try {
              localStorage.setItem(storageKey, JSON.stringify(remoteMsgs.map(message => message.id === 'init-1' ? buildWelcomeMessage() : message)));
            } catch {}
          }
        })
        .catch(() => {});
    }
    return () => {
      mounted = false;
    };
  }, [currentProfile.id, storageKey]);

  const persistMessages = (nextMsgs: EnhancedMessage[]) => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(tutorHistoryForStorage(nextMsgs)));
    } catch {}
    if (currentProfile.id) {
      saveTutorHistoryToFirestore(currentProfile.id, tutorHistoryForStorage(nextMsgs)).catch(() => {});
    }
  };

  const handleResetConversation = () => {
    if (isRecordingVoice) stopVoiceRecord('cancel');
    stopSpeaking();
    const fresh = [buildWelcomeMessage()];
    setMessages(fresh);
    persistMessages(fresh);
  };

  useEffect(() => {
    if (learningContext) {
      setMessages((prev) => {
        if (prev.length === 1 && prev[0].id === 'init-1') {
          return [buildWelcomeMessage()];
        }
        return prev;
      });
    }
  }, [learningContext?.lastCourseTitle, learningContext?.lastCourseProgress]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading, isSpeaking]);

  useEffect(() => {
    modalOpenRef.current = isOpen;
    const unsub = speechService.subscribe((st) => {
      setIsVoiceLoading(Boolean(st.isLoading && st.currentId?.startsWith('tutor-')));
      if (st.error) { setToastNotice(st.error); setTimeout(() => setToastNotice(null), 6500); }
      if (st.currentId && st.currentId.startsWith('tutor-')) {
        setIsSpeaking(Boolean(st.isPlaying && !st.isLoading));
        if (st.currentSentenceText) {
          setSpokenSubtitle(st.currentSentenceText);
        }
        if (st.emotion) {
          setDetectedSpeechEmotion(st.emotion as AvatarEmotion);
        }
        setActiveSpeakingMsgId(st.isPlaying || st.isLoading ? st.currentId.slice('tutor-'.length) : null);
      } else if (!st.isPlaying) {
        setIsSpeaking(false);
        setActiveSpeakingMsgId(null);
      }
    });
    return () => {
      unsub();
      modalOpenRef.current = false;
      captureGenerationRef.current++;
      recordActionRef.current = 'cancel';
      if (mediaRecorderRef.current?.state === 'recording') mediaRecorderRef.current.stop();
      recordingStreamRef.current?.getTracks().forEach(track => track.stop());
      if (recordingLimitRef.current) clearTimeout(recordingLimitRef.current);
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      speechService.stop();
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  // Si une question initiale est passée depuis un cours ou un texte légal, l'envoyer automatiquement
  useEffect(() => {
    if (
      isOpen &&
      initialQuestion &&
      initialQuestion.trim() &&
      handledInitialQuestionRef.current !== initialQuestion.trim()
    ) {
      handledInitialQuestionRef.current = initialQuestion.trim();
      const qToRun = initialQuestion.trim();
      onClearInitialQuestion?.();
      setTimeout(() => {
        handleSendMessage(qToRun);
      }, 180);
    }
  }, [isOpen, initialQuestion]);

  // Si un appel direct (audio, visio ou voice) est demandé depuis le bouton flottant ou le lecteur de cours
  useEffect(() => {
    if (!isOpen || !initialAction) return;
    const targetTutor: VoicePersona = 'vivienne';
    if (initialTutor && initialTutor !== selectedVoice) {
      setSelectedVoice('vivienne');
      speechService.setVoicePersona('vivienne');
    }
    const act = initialAction;
    onClearInitialAction?.();
    setTimeout(() => {
      if (act === 'call') startCall(targetTutor);
      else if (act === 'video') startVideoCall(targetTutor);
      else if (act === 'voice') startVoiceRecord();
    }, 150);
  }, [isOpen, initialAction, initialTutor]);

  useEffect(() => {
    let t: any;
    if (isCallActive || isVideoCallActive) {
      t = setInterval(() => setCallSeconds((s) => s + 1), 1000);
    } else setCallSeconds(0);
    return () => clearInterval(t);
  }, [isCallActive, isVideoCallActive]);

  const formatCallTime = (s: number) =>
    `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  // Nettoyage naturel du texte Markdown pour la synthèse vocale HD d'Aïsha
  const humanizeForSpeech = (raw: string) => {
    return raw
      .replace(/[*#`_>]/g, '')
      .replace(/\|.*\|/g, ' ')
      .replace(/---+/g, ' ')
      .replace(/💡|✨|⚖️|🏛️|📋|👥|🤝|🎓|📄|📢|🛡️|📦|🔄|🌸|🎯|🧩|🚫|🚦|👣|🔒|🗺️|⚠️|🤗|🇨🇩|📐|🧠/g, '')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
      .replace(/\bQ1\b/g, 'Première question')
      .replace(/\bQ2\b/g, 'Deuxième question')
      .replace(/\s+/g, ' ')
      .replace(/\.\.\./g, '…')
      .trim()
      .slice(0, 1800);
  };

  const speak = async (text: string, msgId?: string, customVoice?: VoicePersona, customSpeed?: number, customLanguage?: TutorLanguage, playbackMode?: 'audio' | 'video', explicitQuestion?: string) => {
    if (!text) return;
    const explanationRun = ++explanationRunRef.current;
    const replyIndex=msgId ? messages.findIndex(message=>message.id===msgId) : -1;
    const preceding=replyIndex>=0 ? messages.slice(0,replyIndex) : messages;
    const relatedQuestion=[...preceding].reverse().find(message=>message.sender==='user');
    const questionForVideo=explicitQuestion || relatedQuestion?.media?.transcriptText || relatedQuestion?.text;
    setExplanationMessageId(msgId);
    const spokenLanguage = customLanguage || (msgId ? messages.find(message => message.id === msgId)?.language || 'fr' : 'fr');
    if (!nationalVoiceAvailable(spokenLanguage, text)) { showNotice('La voix installée ne peut pas lire ce passage avec tous ses caractères. Le texte reste disponible.'); return; }
    speechService.unlockAudio();

    const clean = spokenLanguage === 'fr' ? humanizeForSpeech(text) : normalizeNationalSpeech(text);
    if (!clean) return;

    const voiceToUse = customVoice || selectedVoice;
    const speedToUse = customSpeed || tutorSpeed;

    if (playbackMode !== 'audio' && (playbackMode === 'video' || !isCallActive || isVideoCallActive)) {
      // Keep the player visible when a reply starts, including after hiding the portrait.
      if (!isVideoCallActive) setShowStudioStage(true);
      setExplanationVideoProgress(undefined);
      // The MP4 contains the matching voice. Never start a second audio track
      // while this render is pending; audio-only playback is an explicit choice.
      const ready = await tutorVideo.start(clean, voiceToUse, true, false, true, spokenLanguage, {question:questionForVideo,lessonTitle:learningContext?.lastCourseTitle});
      if (explanationRun !== explanationRunRef.current || !modalOpenRef.current) return;
      if (!ready) showNotice('La vidéo est indisponible. Vous pouvez choisir une écoute en audio.');
      return;
    }
    if (playbackMode === 'audio') tutorVideo.stop();

    if (msgId) setActiveSpeakingMsgId(msgId);
    setSpokenSubtitle(clean.split(/(?<=[.!?…])\s+/)[0] || clean.slice(0, 140));

    speechService.play(clean, msgId ? `tutor-${msgId}` : `tutor-${Date.now()}`, {
      speed: speedToUse,
      voice: voiceToUse,
      language: spokenLanguage
    });
  };

  const stopSpeaking = () => {
    explanationRunRef.current++;
    tutorVideo.stop();
    setExplanationVideoProgress(undefined);
    speechService.stop();
    setIsSpeaking(false);
    setActiveSpeakingMsgId(null);
  };

  const handleChangeVoice = (_v: VoicePersona) => {
    const v: VoicePersona = 'vivienne';
    setSelectedVoice(v);
    speechService.setVoicePersona(v);
    const lastBotMsg = [...messages].reverse().find((m) => m.sender === 'tuteur');
    if ((isSpeaking || isVoiceLoading) && lastBotMsg) speak(lastBotMsg.text, lastBotMsg.id, v, tutorSpeed);
    else stopSpeaking();
  };

  const startListening = (autoSendOnFinal = false) => {
    speechService.unlockAudio();
    const SR: any =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      // Si SpeechRecognition n'est pas supporté, basculer automatiquement sur l'enregistreur de Note Vocale (transcrit par Gemini côté serveur)
      startVoiceRecord();
      return;
    }
    stopSpeaking();
    try {
      const rec = new SR();
      rec.lang = 'fr-FR';
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      recognitionRef.current = rec;
      setIsListening(true);
      let latestTranscript = '';
      rec.start();
      rec.onresult = (e: any) => {
        const transcript = Array.from(e.results)
          .map((r: any) => r[0]?.transcript || '')
          .join(' ')
          .trim();
        latestTranscript = transcript;
        if (isCallActive || isVideoCallActive) {
          setInCallQuestionText(transcript);
        } else {
          setInputText(transcript);
        }
        const lastResult = e.results[e.results.length - 1];
        if (lastResult?.isFinal) {
          setIsListening(false);
          if ((autoSendOnFinal || isCallActive || isVideoCallActive) && transcript) {
            setInCallQuestionText('');
            handleSendMessage(transcript);
          }
        }
      };
      rec.onerror = () => {
        setIsListening(false);
        if (!latestTranscript) {
          startVoiceRecord();
        }
      };
      rec.onend = () => {
        setIsListening(false);
      };
    } catch {
      setIsListening(false);
      startVoiceRecord();
    }
  };

  const stopListening = () => {
    try {
      recognitionRef.current?.stop();
    } catch {}
    setIsListening(false);
  };

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const url = URL.createObjectURL(f);
    setPreviewMedia({ type: 'image', url, name: f.name });
    e.target.value = '';
  };
  const handleVideoPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const url = URL.createObjectURL(f);
    setPreviewMedia({ type: 'video', url, name: f.name });
    e.target.value = '';
  };

  const handleAudioPick = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file || isLoading) return;
    const mimeType = tutorAudioMime(file.name, file.type);
    if (!mimeType || file.size > 6000000) { showNotice('Choisissez un vocal de 6 Mo maximum, dans un format audio courant.'); return; }
    speechService.unlockAudio(); stopSpeaking();
    const url = URL.createObjectURL(file);
    try {
      const audioBase64 = await blobToDataUrl(file);
      if (!modalOpenRef.current) { URL.revokeObjectURL(url); return; }
      await handleSendMessage('', { type: 'audio', url, name: file.name, mimeType, audioBase64, pendingUpload: true });
    } catch { URL.revokeObjectURL(url); showNotice('Ce vocal ne peut pas être lu. Essayez un autre fichier.'); }
  };

  const getSupportedAudioMimeType = () => {
    if (typeof MediaRecorder === 'undefined') return '';
    const candidates = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/mp4',
      'audio/ogg;codecs=opus',
      'audio/wav'
    ];
    for (const c of candidates) {
      try {
        if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(c)) {
          return c;
        }
      } catch {}
    }
    return '';
  };

  const checkCallServices = async (video = false, recordingOnly = false) => {
    try {
      const response = await authenticatedFetch('/api/tutor/media/status');
      if (!response.ok) throw new Error();
      const status = await response.json();
      if (!status.transcription) { showNotice('Le service de transcription est indisponible. Vous pouvez écrire votre question.'); return false; }
      if (!recordingOnly && !status.speech) { showNotice('Le service de réponse vocale est indisponible. Réessayez dans un instant.'); return false; }
      if (video && !status.video) { showNotice('La vidéo de la tutrice est indisponible. Vous pouvez utiliser l’appel audio.'); return false; }
      return true;
    } catch { showNotice('Impossible de vérifier les services audio et vidéo. Réessayez.'); return false; }
  };

  const startVoiceRecord = async () => {
    if (capturePendingRef.current || isLoading || mediaRecorderRef.current?.state === 'recording') return;
    speechService.unlockAudio();
    stopSpeaking();
    setLiveVoiceTranscript('');
    liveTranscriptRef.current = '';
    setRecordingSeconds(0);
    recordActionRef.current = 'send';

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showNotice('Le micro n’est pas accessible ici. Vous pouvez joindre un fichier vocal.');
      return;
    }

    capturePendingRef.current = true;
    const capture = ++captureGenerationRef.current;
    let stream: MediaStream | null = null;
    try {
      if (!await checkCallServices(false, true) || !modalOpenRef.current || capture !== captureGenerationRef.current) return;
      if (typeof MediaRecorder === 'undefined') { showNotice('L’enregistrement n’est pas disponible sur ce navigateur. Joignez un fichier audio.'); return; }
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!modalOpenRef.current || capture !== captureGenerationRef.current) { stream.getTracks().forEach(track => track.stop()); return; }
      recordingStreamRef.current = stream;
      const mimeType = getSupportedAudioMimeType();
      const mr = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      const startedAt = Date.now();

      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds(Math.floor((Date.now() - startedAt) / 1000));
      }, 500);

      mr.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      mr.onstop = async () => {
        if (recordingLimitRef.current) clearTimeout(recordingLimitRef.current);
        if (recordingTimerRef.current) {
          clearInterval(recordingTimerRef.current);
          recordingTimerRef.current = null;
        }
        try {
          voiceRecordRecognitionRef.current?.stop();
        } catch {}
        voiceRecordRecognitionRef.current = null;
        stream?.getTracks().forEach((t) => t.stop());
        setIsRecordingVoice(false);

        const action = !modalOpenRef.current || capture !== captureGenerationRef.current ? 'cancel' : recordActionRef.current;
        if (action === 'cancel') {
          setLiveVoiceTranscript('');
          liveTranscriptRef.current = '';
          return;
        }

        const elapsed = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
        const mm = Math.floor(elapsed / 60);
        const ss = String(elapsed % 60).padStart(2, '0');
        const finalMime = mr.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunks, { type: finalMime });
        const url = URL.createObjectURL(blob);
        let audioBase64 = '';
        try {
          audioBase64 = await blobToDataUrl(blob);
        } catch {}

        if (!modalOpenRef.current || capture !== captureGenerationRef.current) { URL.revokeObjectURL(url); return; }
        if (!audioBase64 || blob.size <= 44 || blob.size > 6000000) { URL.revokeObjectURL(url); showNotice('Vocal vide ou trop volumineux. Réessayez avec un enregistrement plus court.'); return; }
        const capturedTranscript = '';
        const mediaAttachment: MediaAttachment = {
          type: 'audio',
          url,
          name: `Voice (${mm}:${ss})`,
          duration: `${mm}:${ss}`,
          audioBase64,
          pendingUpload: true,
          mimeType: finalMime,
          transcriptText: capturedTranscript || undefined
        };

        setLiveVoiceTranscript('');
        liveTranscriptRef.current = '';

        if (action === 'send') {
          await handleSendMessage('', mediaAttachment);
        } else {
          setPreviewMedia(mediaAttachment);
        }
      };

      mediaRecorderRef.current = mr;
      mr.start(250);
      setIsRecordingVoice(true);
      speechService.playTone('chime');

      recordingLimitRef.current = setTimeout(() => {
        if (mr.state === 'recording') {
          recordActionRef.current = 'send';
          mr.stop();
        }
      }, 45000);
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      recordingStreamRef.current = null;
      showNotice('Autorisez le microphone pour enregistrer, ou joignez un fichier vocal.');
    } finally { capturePendingRef.current = false; }
  };

  const stopVoiceRecord = (action: 'send' | 'preview' | 'cancel' = 'send') => {
    recordActionRef.current = action;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    } else {
      setIsRecordingVoice(false);
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
    }
  };

  const handleSendAssistedVoice = async (textForVoice?: string) => {
    if (inputLanguage !== 'fr') { showNotice('Les notes vocales préparées sont disponibles en français. Envoyez votre question dans la langue choisie par écrit.'); return; }
    const rawText = (textForVoice ?? assistedVoiceText ?? inputText).trim();
    if (!rawText) {
      showNotice('Écrivez votre question pour générer et envoyer le Voice.');
      return;
    }
    speechService.unlockAudio();
    let blob:Blob;
    try {blob=await synthesizeVoiceNote(rawText);}catch(error){showNotice(error instanceof Error ? error.message : 'Synthèse impossible.');return;}
    const durationLabel='Synthèse vocale';
    const url = URL.createObjectURL(blob);
    const mediaAttachment: MediaAttachment = {
      type: 'audio',
      url,
      name: `Voice (${durationLabel})`,
      duration: durationLabel,
      mimeType: 'audio/wav',
      transcriptText: rawText
    };
    setAssistedVoiceText('');
    setShowAssistedVoiceBox(false);
    await handleSendMessage(rawText, mediaAttachment);
  };

  const startCall = async (tutorId?: VoicePersona) => {
    if (language!=='fr' && !nationalCapabilities.speech.includes(language)) { showNotice('Aucune voix n’est installée pour un appel dans cette langue.'); return; }
    speechService.unlockAudio();
    recordActionRef.current = 'cancel';
    if (mediaRecorderRef.current?.state === 'recording') mediaRecorderRef.current.stop();
    const callGeneration = ++captureGenerationRef.current;
    if (!await checkCallServices() || !modalOpenRef.current || callGeneration !== captureGenerationRef.current) return;
    stopSpeaking();
    if (callGreetingTimerRef.current) {
      clearTimeout(callGreetingTimerRef.current);
      callGreetingTimerRef.current = null;
    }
    const targetVoice: VoicePersona = 'vivienne';
    if (tutorId && tutorId !== selectedVoice) {
      setSelectedVoice(tutorId);
      speechService.setVoicePersona(tutorId);
    }
    const tutorObj = VIRTUAL_TUTORS.find((t) => t.id === targetVoice) || activeTutor;
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    setHasCameraStream(false);
    setIsVideoCallActive(false);
    setIsCallActive(true);
    setIsCallConnecting(true);
    speechService.playTone('ring');

    const firstName = currentProfile.name ? currentProfile.name.split(' ')[0] : 'cher collègue';
    callGreetingTimerRef.current = setTimeout(() => {
      setIsCallConnecting(false);
      const greetingText = language==='ln' ? 'Mbote. Tokoyekola elongo.' : language==='sw' ? 'Habari. Tutajifunza pamoja.' : tutorObj.greeting(firstName);
      setSpokenSubtitle(greetingText);
      speak(greetingText, `call-greet-${Date.now()}`, targetVoice, tutorSpeed, language, 'audio');
    }, 650);
  };

  const startVideoCall = async (tutorId?: VoicePersona) => {
    if (language!=='fr' && !nationalCapabilities.speech.includes(language)) { showNotice('Aucune voix n’est installée pour une vidéo dans cette langue.'); return; }
    speechService.unlockAudio();
    recordActionRef.current = 'cancel';
    if (mediaRecorderRef.current?.state === 'recording') mediaRecorderRef.current.stop();
    const callGeneration = ++captureGenerationRef.current;
    if (!await checkCallServices(true) || !modalOpenRef.current || callGeneration !== captureGenerationRef.current) return;
    stopSpeaking();
    if (callGreetingTimerRef.current) {
      clearTimeout(callGreetingTimerRef.current);
      callGreetingTimerRef.current = null;
    }
    const targetVoice: VoicePersona = 'vivienne';
    if (tutorId && tutorId !== selectedVoice) {
      setSelectedVoice(tutorId);
      speechService.setVoicePersona(tutorId);
    }
    const tutorObj = VIRTUAL_TUTORS.find((t) => t.id === targetVoice) || activeTutor;
    setIsCallActive(false);
    setIsVideoCallActive(true);
    setIsCallConnecting(true);
    speechService.playTone('ring');

    // Réutiliser le flux vidéo s'il est déjà actif (ex. changement de tutrice en pleine visio)
    const existingActiveVideo =
      localStreamRef.current &&
      localStreamRef.current.getVideoTracks().some((t) => t.readyState === 'live');

    if (!existingActiveVideo && navigator.mediaDevices?.getUserMedia) {
      try {
        // Demander uniquement la vidéo pour le retour caméra (muet) afin de ne jamais bloquer le micro SpeechRecognition / MediaRecorder
        const s = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false
        });
        if (!modalOpenRef.current || callGeneration !== captureGenerationRef.current) { s.getTracks().forEach(track => track.stop()); return; }
        localStreamRef.current = s;
        setHasCameraStream(true);
        setIsCameraOff(false);
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = s;
          await localVideoRef.current.play().catch(() => {});
        }
      } catch {
        setHasCameraStream(false);
        setIsCameraOff(true);
        showNotice('Caméra inaccessible. Autorisez-la dans votre navigateur ; la conversation peut continuer sans votre image.');
      }
    } else if (existingActiveVideo) {
      setHasCameraStream(true);
      if (localVideoRef.current && localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
        localVideoRef.current.play().catch(() => {});
      }
    }

    if (!modalOpenRef.current || callGeneration !== captureGenerationRef.current) return;
    const firstName = currentProfile.name ? currentProfile.name.split(' ')[0] : 'cher collègue';
    callGreetingTimerRef.current = setTimeout(() => {
      setIsCallConnecting(false);
      const greetingText = language==='ln' ? 'Mbote. Tokoyekola elongo.' : language==='sw' ? 'Habari. Tutajifunza pamoja.' : tutorObj.greeting(firstName);
      setSpokenSubtitle(greetingText);
      speak(greetingText, `visio-greet-${Date.now()}`, targetVoice, tutorSpeed, language, 'video');
    }, 650);
  };

  const toggleCamera = async () => {
    if (hasCameraStream && localStreamRef.current) {
      const nextOff = !isCameraOff;
      localStreamRef.current.getVideoTracks().forEach((t) => {
        t.enabled = !nextOff;
      });
      setIsCameraOff(nextOff);
      return;
    }
    if (navigator.mediaDevices?.getUserMedia) {
      const cameraGeneration = captureGenerationRef.current;
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false
        });
        if (!modalOpenRef.current || cameraGeneration !== captureGenerationRef.current) { s.getTracks().forEach(track => track.stop()); return; }
        localStreamRef.current = s;
        setHasCameraStream(true);
        setIsCameraOff(false);
      } catch {
        setHasCameraStream(false);
        setIsCameraOff(true);
        showNotice('Autorisez la caméra dans votre navigateur pour l’activer.');
      }
    } else {
      setIsCameraOff(true);
      showNotice('La caméra n’est pas disponible sur ce navigateur.');
    }
  };

  const endCall = () => {
    captureGenerationRef.current++;
    recordActionRef.current = 'cancel';
    recordingStreamRef.current?.getTracks().forEach(track => track.stop());
    if (callGreetingTimerRef.current) {
      clearTimeout(callGreetingTimerRef.current);
      callGreetingTimerRef.current = null;
    }
    stopSpeaking();
    stopListening();
    if (isRecordingVoice) stopVoiceRecord('cancel');
    speechService.playTone('hangup');
    setIsCallActive(false);
    setIsVideoCallActive(false);
    setIsCallConnecting(false);
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    setHasCameraStream(false);
    setCallSeconds(0);
  };

  useEffect(() => {
    if (isVideoCallActive && !isCameraOff && localVideoRef.current && localStreamRef.current) {
      if (localVideoRef.current.srcObject !== localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      localVideoRef.current.play().catch(() => {});
    }
  }, [isVideoCallActive, isCameraOff, hasCameraStream]);

  // Réponse interactive à une carte Quiz Q/R dans le chat
  const handleSelectQuizAnswer = (msgId: string, optionIdx: number) => {
    setMessages((prev) => {
      const updated = prev.map((m) => {
        if (m.id !== msgId || !m.interactiveQuiz) return m;
        const isCorrect = optionIdx === m.interactiveQuiz.correctIndex;
        const spokenFeedback = isCorrect
          ? `Bravo ${currentProfile.name.split(' ')[0]} ! C'est exactement la bonne réponse. ${m.interactiveQuiz.explanation}`
          : `Pas tout à fait, ${currentProfile.name.split(' ')[0]}. La bonne réponse était l'option ${String.fromCharCode(
              65 + m.interactiveQuiz.correctIndex
            )}. ${m.interactiveQuiz.explanation}`;
        if (autoSpeak) {
          setTimeout(() => speak(spokenFeedback, m.id), 60);
        }
        return {
          ...m,
          selectedQuizOption: optionIdx
        };
      });
      persistMessages(updated);
      return updated;
    });
  };

  const handleSendMessage = async (textToSend?: string, customMedia?: MediaAttachment | null) => {
    const mediaToSend = customMedia !== undefined ? customMedia : previewMedia;
    const directVoice = mediaToSend?.type === 'audio' && !!mediaToSend.audioBase64;
    const text = directVoice ? '' : (textToSend !== undefined ? textToSend : inputText).trim();
    if ((!text && !mediaToSend) || isLoading) return;
    if (isRecordingVoice && !directVoice) stopVoiceRecord('cancel');

    speechService.unlockAudio();
    stopSpeaking();

    const userMsgId = `user-${Date.now()}`;
    const displayUserText = directVoice ? `Message vocal${mediaToSend?.duration ? ' · ' + mediaToSend.duration : ''}` :
      text ||
      mediaToSend?.transcriptText ||
      (mediaToSend?.type === 'image'
        ? '📷 Image jointe — analyse juridique du document'
        : mediaToSend?.type === 'video'
        ? '🎥 Vidéo jointe'
        : `🎙️ Note vocale envoyée à ${activeTutor.name} (${mediaToSend?.duration || '0:05'})`);

    const userMsg: EnhancedMessage = {
      id: userMsgId,
      sender: 'user',
      text: displayUserText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      media: mediaToSend || undefined,
      isVoice: mediaToSend?.type === 'audio'
    };
    const nextAfterUser = [...messagesRef.current, userMsg];
    setMessages(nextAfterUser);
    persistMessages(nextAfterUser);
    if (textToSend === undefined) setInputText('');
    if (customMedia === undefined) setPreviewMedia(null);
    setIsLoading(true);
    let updatedUserMessages = nextAfterUser;

    try {
      const excerptForRag = learningContext?.lastCourseExcerpt
        ? ` | Leçon en cours: ${learningContext.lastCourseExcerpt}`
        : '';
      const lessonsForRag = learningContext?.lastCourseLessons
        ? ` | Leçons du cours: ${learningContext.lastCourseLessons}`
        : '';
      const effectiveMessage = directVoice ? '' :
        text ||
        mediaToSend?.transcriptText ||
        (mediaToSend?.type === 'audio'
          ? ''
          : mediaToSend
          ? `[${mediaToSend.type} joint: ${mediaToSend.name}]`
          : '');

      const body: any = {
        message: effectiveMessage,
        language,
        inputLanguage: mediaToSend?.type === 'audio' ? 'fr' : inputLanguage,
        history: nextAfterUser.slice(-8).map(({ sender, text, sourceReply, sourceText }) => ({ sender, text: sourceReply || sourceText || text })),
        context: `Profil du tuteur sélectionné: ${activeTutor.name} (${activeTutor.title}) | Utilisateur: ${currentProfile.name}, Rôle: ${currentProfile.roleTitle}, Institution: ${currentProfile.institution}, Niveau: ${levelLabel(currentProfile.level, currentProfile.levelKey, peekLevelSettings())} | Dernier cours: ${
          learningContext
            ? `${learningContext.lastCourseTitle} (${learningContext.lastCourseCode}) ${learningContext.lastCourseProgress}%`
            : 'aucun'
        }${excerptForRag}${lessonsForRag}`,
        userName: currentProfile.name,
        tutorPersona: selectedVoice,
        learningContext: learningContext
          ? `${learningContext.lastCourseTitle} (${learningContext.lastCourseCode}, ${learningContext.lastCourseProgress}% — ${learningContext.lastCourseCategory}) | Récents: ${learningContext.recentTitles} | Global ${learningContext.overallProgress}%${excerptForRag}`
          : null,
        lastCourse: learningContext,
        mediaType: mediaToSend?.type || null,
        hasMedia: !!mediaToSend,
        audioBase64: mediaToSend?.type === 'audio' ? mediaToSend.audioBase64 : undefined,
        audioMimeType: mediaToSend?.type === 'audio' ? mediaToSend.mimeType : undefined
      };
      const response = await authenticatedFetch('/api/ai/tutor', {
        onTutorWarming: setIsTutorWarming,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await response.json().catch(() => ({}));

      // Si le serveur a transcrit la note vocale audio, enrichir le message utilisateur avec la transcription
      const transcribedText = typeof data.transcribedText === 'string' ? data.transcribedText.trim() : '';
      updatedUserMessages = transcribedText && directVoice
        ? nextAfterUser.map((m) =>
            m.id === userMsgId
              ? { ...m, media: { ...m.media!, transcriptText: transcribedText, ...(/^\/api\/ai\/tutor-voice\/[a-f0-9]{64}$/.test(data.voiceRecordingUrl || '') ? { url: data.voiceRecordingUrl, audioBase64: undefined, pendingUpload: false } : {}) } }
              : m
          )
        : nextAfterUser;

      if (!response.ok || !data.reply?.trim()) throw Object.assign(new Error(data.error || 'La réponse n’a pas pu être chargée. Réessayez.'), { sourceReply: typeof data.sourceReply === 'string' ? data.sourceReply : undefined });

      const reply: string =
        data.reply ||
        (response.ok
          ? "Pardonne-moi cette petite seconde d'attente, je suis de tout cœur avec toi — dis-moi comment je peux t'éclairer."
          : "Je reste tout près de toi pour t'expliquer chaque règle de la loi du 27 avril 2010 avec simplicité.");
      if (typeof data.translatedQuestion === 'string') updatedUserMessages = updatedUserMessages.map(message => message.id === userMsgId ? { ...message, sourceText: data.translatedQuestion, language: inputLanguage } : message);
      const botMsgId = `bot-${Date.now()}`;
      const botMsg: EnhancedMessage = {
        id: botMsgId,
        sender: 'tuteur',
        text: reply,
        language: tutorLanguage(data.language),
        sourceReply: typeof data.sourceReply === 'string' ? data.sourceReply : undefined,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        sources: data.sources || [
          `${activeTutor.name} • Pédagogie humaine`,
          'Loi n° 10/010 du 27 avril 2010',
          'Manuel ARMP RDC'
        ],
        suggestedFollowUps: Array.isArray(data.suggestedFollowUps)
          ? data.suggestedFollowUps
          : [
              'Peux-tu me donner un exemple concret ?',
              'Lance-moi un Quiz interactif sur ce sujet',
              'Quelles sont les pièces à vérifier ?'
            ],
        interactiveQuiz: data.interactiveQuiz || undefined
      };
      const updatedConversation = [...updatedUserMessages, botMsg];
      setMessages(updatedConversation);
      persistMessages(updatedConversation);

      if (autoSpeak || mediaToSend?.type === 'audio' || isCallActive || isVideoCallActive) {
        setTimeout(() => speak(reply, botMsgId, undefined, undefined, tutorLanguage(data.language), undefined, transcribedText || updatedUserMessages.find(message=>message.id===userMsgId)?.text), 80);
      }
    } catch (error) {
      const fallbackBotMsg: EnhancedMessage = {
        id: `bot-${Date.now()}`,
        sender: 'tuteur',
        text: error instanceof Error && error.name !== 'TimeoutError' ? error.message : 'Le tuteur met trop de temps à répondre. Réessayez dans un instant.',
        sourceReply: error && typeof error === 'object' && 'sourceReply' in error && typeof error.sourceReply === 'string' ? error.sourceReply : undefined,
        timestamp: 'À l’instant',
        sources: [],
        suggestedFollowUps: [
          'Quelles sont les 8 étapes d’un marché public ?',
          'Lance-moi un Quiz interactif Q/R',
          'Comment fonctionne le recours gracieux ?'
        ]
      };
      const updatedErr = [...updatedUserMessages, fallbackBotMsg];
      setMessages(updatedErr);
      persistMessages(updatedErr);
    } finally {
      setIsLoading(false);
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  if (!isOpen) return null;

  const activeCategoryObj =
    QA_CATEGORIES.find((c) => c.id === activeCategory) || QA_CATEGORIES[0];

  const effectiveTutorEmotion: AvatarEmotion = !presentation.facialExpressions ? 'pedagogical'
    : isListening || isRecordingVoice ? 'empathetic' : isLoading ? 'curious' : isSpeaking ? detectedSpeechEmotion : 'smiling';

  return (
    <div className="tutor-overlay fixed inset-0 z-[130] flex items-end sm:items-center justify-center p-0 sm:p-4 lg:p-6 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="tutor-dialog-title" className="tutor-dialog bg-white dark:bg-slate-900 w-full max-w-6xl h-[100dvh] sm:h-[92vh] sm:max-h-[840px] rounded-none sm:rounded-3xl shadow-2xl flex flex-col border-0 sm:border border-slate-200 dark:border-slate-800 overflow-hidden relative">
        {/* Toast Notice interne */}
        {toastNotice && (
          <div className="absolute top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold shadow-xl border border-white/15">
            {toastNotice}
          </div>
        )}

        <header className="tutor-header">
          <div className="min-w-0">
            <p className="tutor-eyebrow">Votre espace d’apprentissage</p>
            <h2 id="tutor-dialog-title">{activeTutor.name}</h2>
            <p className="tutor-course">{learningContext?.lastCourseTitle || 'Un accompagnement, à votre rythme'}</p>
          </div>
          <div className="tutor-header-actions">
            <button type="button" onClick={() => startCall()} className="tutor-icon-button" aria-label={`Appeler ${activeTutor.name}`} title="Appel audio"><Phone size={18} /></button>
            <button type="button" onClick={() => startVideoCall()} className="tutor-icon-button" aria-label={`Voir ${activeTutor.name} en visio`} title="Visio"><Video size={18} /></button>
            <details className="tutor-options">
              <summary className="tutor-icon-button" aria-label="Préférences de lecture" title="Préférences"><Sliders size={18} /></summary>
              <div className="tutor-options-panel">
                <h3>Votre confort de lecture</h3>
                <label>Langue de réponse<select value={language} onChange={event => { stopSpeaking(); setLanguage(tutorLanguage(event.target.value)); }}>{TUTOR_LANGUAGES.map(item => <option key={item.code} value={item.code} disabled={item.code !== 'fr' && !nationalCapabilities.translation.includes(item.code)}>{item.label}</option>)}</select></label>
                <label>Langue de ma question<select value={inputLanguage} onChange={event => setInputLanguage(tutorLanguage(event.target.value))}>{TUTOR_LANGUAGES.map(item => <option key={item.code} value={item.code} disabled={item.code !== 'fr' && !nationalCapabilities.translation.includes(item.code)}>{item.label}</option>)}</select></label>
                {(language !== 'fr' || inputLanguage !== 'fr') && <p role="status">Traduction automatique à vérifier. {language === 'fr' ? '' : language === 'ln' ? 'Voix locale lingala : prononciation à vérifier.' : language === 'sw' ? 'L’accent congolais reste à valider.' : nationalCapabilities.speech.includes(language) ? (language === 'kg' ? 'Voix locale expérimentale en kituba de RDC : vérifiez la prononciation.' : 'Voix locale tshiluba : prononciation à vérifier.') : 'Lecture audio indisponible dans cette langue.'} Les notes vocales sont transcrites en français.</p>}
                <label>Voix<select value={nationalCapabilities.consistentVoice || language !== 'fr' ? 'studio' : voiceMode} disabled={nationalCapabilities.consistentVoice || language !== 'fr'} onChange={event => { const mode = event.target.value as 'studio' | 'device'; speechService.setVoiceMode(mode); setVoiceMode(mode); }}><option value="studio">{nationalCapabilities.consistentVoice ? 'Même voix dans toutes les langues' : 'Voix naturelle'}</option><option value="device">Voix de cet appareil</option></select></label>
                <label>Vitesse<select value={tutorSpeed} onChange={e => setTutorSpeed(Number(e.target.value))}><option value={0.88}>Posée</option><option value={0.95}>Équilibrée</option><option value={1.1}>Rapide</option></select></label>
                <label className="tutor-option-check"><input type="checkbox" checked={autoSpeak && (language === 'fr' || nationalCapabilities.speech.includes(language))} disabled={language !== 'fr' && !nationalCapabilities.speech.includes(language)} onChange={e => { userChangedAutoSpeak.current = true; if (!e.target.checked) stopSpeaking(); setAutoSpeak(e.target.checked); }} />Lire les réponses à voix haute</label>
                <label className="tutor-option-check"><input type="checkbox" checked={showStudioStage} onChange={e => setShowStudioStage(e.target.checked)} />Afficher le portrait</label>
                <button type="button" disabled={language !== 'fr' && !nationalCapabilities.speech.includes(language)} onClick={() => speak(language === 'ln' ? 'Mbote. Tokoyekola elongo.' : language === 'sw' ? 'Habari. Tutajifunza pamoja.' : language === 'lua' ? 'Moyo. Tuetu tulonga pamue.' : language === 'kg' ? 'Mbote. Beto ke longuka kisika mosi.' : activeTutor.greeting(currentProfile.name), undefined, selectedVoice, tutorSpeed, language)}>Écouter cette voix</button>
                <button type="button" onClick={handleResetConversation}>Nouvelle conversation</button>
                <button type="button" onClick={() => setShowAssistedVoiceBox(v => !v)}>Préparer une note vocale</button>
              </div>
            </details>
            <button type="button" onClick={() => { stopSpeaking(); onClose(); }} className="tutor-icon-button" aria-label="Fermer le tuteur"><X size={20} /></button>
          </div>
        </header>
        <div className="tutor-selection">
          <span className="text-sm font-semibold">Aïsha · Votre tutrice</span>
          {!showStudioStage && (isSpeaking || isVoiceLoading) && <button type="button" onClick={stopSpeaking} className="tutor-stop"><Pause size={14} />Arrêter la lecture</button>}
          <span role="status" className="tutor-status"><i className={isSpeaking ? 'speaking' : ''} />{isVoiceLoading ? 'Préparation de la voix…' : isSpeaking ? 'Lecture en cours' : isLoading ? 'Préparation de la réponse…' : isListening || isRecordingVoice ? 'À votre écoute' : 'Disponible'}</span>
        </div>

        <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
          {showStudioStage && (
            <aside className="tutor-portrait-panel">
              <div className="tutor-portrait">
                <TutorVideoPlayer onSegmentEnd={tutorVideo.advance} onPlaybackStart={tutorVideo.prefetchNext} onAutoplayBlocked={tutorVideo.handleAutoplayBlocked} onProgress={setExplanationVideoProgress} persona={selectedVoice} active={!isVideoCallActive && !isCallActive} state={tutorVideo.state} onStop={tutorVideo.stop} onAudioOnly={tutorVideo.listenWithoutVideo} onRetry={tutorVideo.retry}>
                  <AishaAvatar isSpeaking={isSpeaking} isListening={isListening || isRecordingVoice} isLoading={isLoading} emotion={effectiveTutorEmotion} tutorPersona={selectedVoice} variant="studio" motionMode={presentation.motion} facialExpressions={presentation.facialExpressions} handGestures={presentation.handGestures} showBadge={false} />
                </TutorVideoPlayer>

              </div>
              <div className="tutor-listening-card">
                <span className="tutor-eyebrow">{isSpeaking ? 'À l’écoute' : 'À vos côtés'}</span>
                <p>{isSpeaking && spokenSubtitle ? spokenSubtitle : 'Une question, un doute, un exercice : avançons ensemble.'}</p>
                {(isSpeaking || isVoiceLoading) && <button type="button" onClick={stopSpeaking} className="tutor-stop"><Pause size={14} />Arrêter la lecture</button>}
              </div>
            </aside>
          )}

          {/* RIGHT PANEL: CATEGORIZED Q&A MATRIX + CONVERSATION STREAM + INPUT */}
          <div className="flex-1 flex flex-col min-w-0 min-h-0">
            <details className="tutor-question-explorer">
              <summary><BookOpen size={16} />Explorer des questions<ChevronDown size={15} /></summary>
              <div className="tutor-question-content">
                <label htmlFor="tutor-topic">Thème<select id="tutor-topic" value={activeCategory} onChange={e => setActiveCategory(e.target.value as QACategoryId)}>{QA_CATEGORIES.map(cat => <option key={cat.id} value={cat.id}>{cat.label}</option>)}</select></label>
                <div>{activeCategoryObj.questions.slice(0, 3).map(question => <button type="button" key={question} disabled={isLoading} onClick={() => handleSendMessage(question)}>{question}<ChevronRight size={14} /></button>)}</div>
                <button type="button" className="tutor-quiz-link" disabled={isLoading} onClick={() => handleSendMessage('Lance-moi un Quiz interactif Q/R sur mon cours')}><Award size={15} />M’entraîner avec un quiz</button>
              </div>
            </details>

            {/* 2. Fil de Discussion Questions / Réponses */}
            <div className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-4 bg-gradient-to-b from-white to-slate-50/70 dark:from-slate-900 dark:to-slate-950">
              {messages.map((storedMsg, msgIdx) => {
                const msg = storedMsg.sender === 'tuteur' && tutorLanguage(storedMsg.language) !== 'fr' ? {...storedMsg,text:stripNationalArmpFooter(storedMsg.text)} : storedMsg;
                const isThisMsgSpeaking = isSpeaking && activeSpeakingMsgId === msg.id;
                const illustratedReply = tutorLanguage(msg.language) === 'fr' && msg.sender === 'tuteur' && msg.id.startsWith('bot-') && !msg.interactiveQuiz && msg.text.trim().split(/\s+/).length >= 18;
                const previousQuestion = messages.slice(0,msgIdx).reverse().find(m=>m.sender==='user');
                const question = previousQuestion?.media?.transcriptText || previousQuestion?.text || learningContext?.lastCourseTitle || 'Comprendre la notion';
                const isLastBotMsg =
                  msg.sender === 'tuteur' && msgIdx === messages.length - 1;

                return (
                  <div key={msg.id} className="space-y-2">
                    <div
                      className={`flex items-start gap-2.5 sm:gap-3 ${
                        msg.sender === 'user' ? 'flex-row-reverse' : 'flex-row'
                      }`}
                    >
                      {msg.sender === 'user' ? (
                        <div className="w-8 h-8 rounded-full bg-blue-600 text-white flex items-center justify-center flex-shrink-0 text-xs font-bold shadow-xs">
                          <User className="w-4 h-4" />
                        </div>
                      ) : (
                        <div className="tutor-message-avatar" aria-hidden="true"><GraduationCap size={17} /></div>
                      )}

                      <div
                        className={`max-w-[88%] sm:max-w-[82%] rounded-2xl p-3.5 sm:p-4 text-sm leading-relaxed shadow-xs ${
                          msg.sender === 'user'
                            ? 'bg-blue-600 text-white rounded-tr-none'
                            : 'bg-white dark:bg-slate-800/95 text-slate-800 dark:text-slate-100 rounded-tl-none border border-slate-200/90 dark:border-slate-700/90'
                        }`}
                      >
                        {/* Médias joints */}
                        {msg.media?.type === 'image' && (
                          <img
                            src={msg.media.url}
                            alt={msg.media.name}
                            className="rounded-xl mb-2.5 max-h-52 w-auto object-contain border border-slate-200 dark:border-slate-700"
                          />
                        )}
                        {msg.media?.type === 'video' && (
                          <video
                            src={msg.media.url}
                            controls
                            className="rounded-xl mb-2.5 max-h-52 w-full bg-black"
                          />
                        )}
                        {msg.media?.type === 'audio' && (
                          <div className="flex flex-wrap items-center gap-2 mb-2.5 p-2 rounded-xl bg-black/10 dark:bg-white/5 border border-white/10">
                            <div className="w-8 h-8 rounded-full bg-blue-500 text-white flex items-center justify-center">
                              <Volume2 className="w-4 h-4" />
                            </div>
                            {(msg.media.url || msg.media.audioBase64) && <audio controls src={msg.media.url || msg.media.audioBase64} className="min-w-0 flex-1 h-8" onPlay={() => stopSpeaking()} />}
                            {msg.media.pendingUpload && msg.media.audioBase64 && !isLoading && <button type="button" onClick={() => void handleSendMessage('', msg.media)} className="min-h-10 text-xs underline">Réessayer ce vocal</button>}
                            {msg.media.transcriptText && <details className="basis-full text-xs"><summary className="min-h-8 cursor-pointer pt-2">Voir la transcription</summary><p className="pt-2 leading-relaxed">{msg.media.transcriptText}</p></details>}
                          </div>
                        )}

                        {/* Contenu formaté */}
                        {illustratedReply ? <ReferenceExplanationStage key={msg.id} title={question} text={msg.text} autoPlay={isLastBotMsg && isOpen} progress={msg.id === explanationMessageId ? explanationVideoProgress : undefined} spokenText={isThisMsgSpeaking ? spokenSubtitle : undefined} onListen={() => speak(msg.text, msg.id)} /> : <div className="prose prose-sm dark:prose-invert max-w-none">
                          {renderMarkdown(msg.text)}
                        </div>}

                        {msg.sourceReply && <details className="mt-3 text-sm"><summary className="cursor-pointer min-h-8">Traduction automatique · Voir la réponse française d’origine</summary><div className="prose prose-sm dark:prose-invert max-w-none pt-2" lang="fr">{renderMarkdown(msg.sourceReply)}</div></details>}

                        {/* Carte Quiz Interactive Q/R si présente */}
                        {msg.interactiveQuiz && (
                          <div className="mt-3.5 p-3.5 sm:p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/90 border-2 border-blue-500/30 space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-black uppercase tracking-wider text-blue-600 dark:text-blue-400 flex items-center gap-1.5">
                                <Award className="w-4 h-4 text-amber-500" /> Défi Q/R Interactif
                              </span>
                              <span className="text-[10px] font-mono text-slate-500">
                                {msg.interactiveQuiz.legalRef}
                              </span>
                            </div>

                            <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                              {msg.interactiveQuiz.question}
                            </p>

                            <div className="grid grid-cols-1 gap-2">
                              {msg.interactiveQuiz.options.map((opt, optIdx) => {
                                const hasAnswered = msg.selectedQuizOption !== undefined;
                                const isPicked = msg.selectedQuizOption === optIdx;
                                const isRight = optIdx === msg.interactiveQuiz!.correctIndex;

                                let btnStyle =
                                  'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-blue-500 text-slate-800 dark:text-slate-200';
                                if (hasAnswered) {
                                  if (isRight) {
                                    btnStyle =
                                      'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-500 text-emerald-900 dark:text-emerald-200 font-bold';
                                  } else if (isPicked) {
                                    btnStyle =
                                      'bg-rose-50 dark:bg-rose-950/60 border-rose-500 text-rose-900 dark:text-rose-200';
                                  } else {
                                    btnStyle =
                                      'bg-slate-100/60 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 text-slate-400';
                                  }
                                }

                                return (
                                  <button
                                    key={optIdx}
                                    onClick={() => handleSelectQuizAnswer(msg.id, optIdx)}
                                    disabled={hasAnswered}
                                    className={`w-full text-left px-3 py-2.5 rounded-xl border text-xs transition flex items-center justify-between gap-2 ${btnStyle}`}
                                  >
                                    <span>
                                      <strong className="mr-1.5">
                                        {String.fromCharCode(65 + optIdx)}.
                                      </strong>
                                      {opt}
                                    </span>
                                    {hasAnswered && isRight && (
                                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                    )}
                                    {hasAnswered && isPicked && !isRight && (
                                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                                    )}
                                  </button>
                                );
                              })}
                            </div>

                            {msg.selectedQuizOption !== undefined && (
                              <div
                                className={`p-3 rounded-xl text-xs leading-relaxed border ${
                                  msg.selectedQuizOption === msg.interactiveQuiz.correctIndex
                                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                                    : 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-200'
                                }`}
                              >
                                <div className="font-black mb-0.5">
                                  {msg.selectedQuizOption === msg.interactiveQuiz.correctIndex
                                    ? '✓ Excellente réponse !'
                                    : `✗ La bonne réponse était ${String.fromCharCode(
                                        65 + msg.interactiveQuiz.correctIndex
                                      )}`}
                                </div>
                                <p>{msg.interactiveQuiz.explanation}</p>
                                <button
                                  onClick={() =>
                                    handleSendMessage(
                                      'Donne-moi une autre question de Quiz interactif Q/R'
                                    )
                                  }
                                  className="mt-2 px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-[11px] inline-flex items-center gap-1"
                                >
                                  <Sparkles className="w-3 h-3" /> Question suivante →
                                </button>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Sources et fondements légaux */}
                        {msg.sources && msg.sources.length > 0 && (
                          <div className="mt-3 pt-2 border-t border-slate-200/80 dark:border-slate-700/80 flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="text-slate-500 dark:text-slate-400 font-semibold flex items-center gap-1">
                              <Scale className="w-3 h-3 text-amber-500" /> Fondement :
                            </span>
                            {msg.sources.map((src, i) => (
                              <span
                                key={i}
                                className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 font-medium"
                              >
                                {src}
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Barre d'actions du message (Écouter / Pause / Copier) */}
                        <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                          <span>{msg.timestamp}</span>
                          {msg.sender === 'tuteur' && (
                            <div className="flex items-center gap-3">
                              {isThisMsgSpeaking ? (
                                <button
                                  onClick={stopSpeaking}
                                  className="flex items-center gap-1 text-rose-500 font-bold hover:underline"
                                >
                                  <Pause className="w-3.5 h-3.5" /> Pause vocale
                                </button>
                              ) : (
                                <button
                                  onClick={() => speak(msg.text, msg.id)}
                                  className="flex items-center gap-1 text-blue-600 dark:text-blue-400 font-bold hover:underline"
                                  title="Écouter cette réponse avec le profil sélectionné"
                                >
                                  <Volume2 className="w-3.5 h-3.5" /> Écouter
                                </button>
                              )}

                              <button
                                onClick={() => copyToClipboard(msg.text, msg.id)}
                                className="flex items-center gap-1 hover:text-slate-600 dark:hover:text-slate-200 transition"
                              >
                                {copiedId === msg.id ? (
                                  <>
                                    <Check className="w-3 h-3 text-emerald-500" />
                                    <span className="text-emerald-500 font-bold">Copié</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" /> Copier
                                  </>
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Questions de relance suggérées sous la dernière réponse d'Aïsha */}
                    {isLastBotMsg &&
                      !isLoading &&
                      Array.isArray(msg.suggestedFollowUps) &&
                      msg.suggestedFollowUps.length > 0 && (
                        <div className="pl-11 flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-[10px] font-bold text-slate-500 flex items-center gap-1 mr-1">
                            <MessageSquarePlus className="w-3 h-3 text-blue-500" /> Pour continuer
                          </span>
                          {msg.suggestedFollowUps.slice(0, 2).map((followUp, fIdx) => (
                            <button
                              key={fIdx}
                              onClick={() => handleSendMessage(followUp)}
                              className="px-2.5 py-1 rounded-xl bg-blue-50/90 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-900/50 border border-blue-200/80 dark:border-blue-800/70 text-blue-700 dark:text-blue-300 text-[11px] font-semibold transition flex items-center gap-1"
                            >
                              <span>{followUp}</span>
                              <ChevronRight className="w-3 h-3" />
                            </button>
                          ))}
                        </div>
                      )}
                  </div>
                );
              })}

              {isLoading && (
                <div className="flex items-start gap-3">
                  <AishaAvatar motionMode={presentation.motion} facialExpressions={presentation.facialExpressions} handGestures={presentation.handGestures} isLoading={true} isSpeaking={false} size={36} />
                  <div className="bg-white dark:bg-slate-800 rounded-2xl rounded-tl-none p-3.5 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2.5 border border-slate-200 dark:border-slate-700 shadow-xs">
                    <Loader2 className="w-4 h-4 text-blue-600 animate-spin" />
                    <span role="status">
                      {isTutorWarming ? 'Le moteur se réveille. Le premier démarrage peut prendre quelques minutes ; votre question est conservée.' : `${activeTutor.name} prépare votre explication…`}
                    </span>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Barre d'enregistrement de Note Vocale (Voice) en direct */}
            {isRecordingVoice && (
              <div className="mx-3 sm:mx-4 mb-2 p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border-2 border-rose-500/60 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 shadow-lg animate-in fade-in">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-3 h-3 rounded-full bg-rose-600 animate-ping shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-black text-rose-800 dark:text-rose-200 flex items-center gap-2">
                      <span>🎙️ Enregistrement vocal pour {activeTutor.name}</span>
                      <span className="font-mono px-2 py-0.5 rounded-md bg-rose-600 text-white text-[11px]">
                        {formatCallTime(recordingSeconds)}
                      </span>
                    </div>
                    <p className="text-[11px] text-rose-700 dark:text-rose-300 truncate mt-0.5">
                      {liveVoiceTranscript
                        ? `Transcription : « ${liveVoiceTranscript} »`
                        : 'Parlez, puis envoyez le vocal · 45 s maximum avant envoi automatique.'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 w-full sm:w-auto justify-end">
                  <button
                    type="button"
                    onClick={() => stopVoiceRecord('cancel')}
                    className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold hover:text-rose-600"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    onClick={() => stopVoiceRecord('preview')}
                    className="px-2.5 py-1.5 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-900 dark:text-amber-200 text-xs font-bold"
                  >
                    Aperçu
                  </button>
                  <button
                    type="button"
                    onClick={() => stopVoiceRecord('send')}
                    className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 shadow-sm"
                  >
                    <Send className="w-3.5 h-3.5" /> Envoyer le vocal
                  </button>
                </div>
              </div>
            )}

            {/* Générateur de Voice Assisté (si micro bloqué ou sans micro matériel) */}
            {showAssistedVoiceBox && !isRecordingVoice && (
              <div className="mx-3 sm:mx-4 mb-2 p-3 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-300 dark:border-indigo-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                    <Waves className="w-4 h-4 text-indigo-600" /> Créer & Envoyer un Voice à {activeTutor.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAssistedVoiceBox(false)}
                    className="text-xs text-slate-500 hover:text-rose-600 font-bold"
                  >
                    Fermer
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={assistedVoiceText}
                    onChange={(e) => setAssistedVoiceText(e.target.value)}
                    placeholder="Saisissez le contenu de votre note vocale (converti en fichier audio .wav)…"
                    className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 text-xs text-slate-800 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => handleSendAssistedVoice()}
                    className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-1.5 shrink-0"
                  >
                    <Volume2 className="w-3.5 h-3.5" /> Envoyer Voice
                  </button>
                </div>
              </div>
            )}

            {/* Preview média avant envoi */}
            {previewMedia && (
              <div className="mx-3 sm:mx-4 mb-2 p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  {previewMedia.type === 'image' && (
                    <img
                      src={previewMedia.url}
                      alt="preview"
                      className="h-14 rounded-lg border object-cover"
                    />
                  )}
                  {previewMedia.type === 'video' && (
                    <video
                      src={previewMedia.url}
                      className="h-14 rounded-lg border bg-black"
                    />
                  )}
                  {previewMedia.type === 'audio' && (
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs font-bold text-blue-700 dark:text-blue-300">
                        <Volume2 className="w-4 h-4 text-blue-600" /> {previewMedia.name}
                      </div>
                      <audio controls src={previewMedia.url} className="h-8 w-full max-w-xs" />
                    </div>
                  )}
                  <div className="text-[11px] font-bold truncate mt-1">{previewMedia.name}</div>
                </div>
                <button
                  type="button"
                  onClick={() => handleSendMessage()}
                  className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black flex items-center gap-1"
                >
                  <Send className="w-3.5 h-3.5" /> Envoyer
                </button>
                <button
                  onClick={() => setPreviewMedia(null)}
                  className="p-1.5 rounded-full bg-white dark:bg-slate-800 border text-slate-600 hover:text-rose-600"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* 3. Zone de saisie Question écrite / vocale / média */}
            <div className="p-3 sm:p-4 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shrink-0">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSendMessage();
                }}
                className="flex items-end gap-1.5 sm:gap-2"
              >
                <div className="flex items-center gap-1">
                  <input ref={fileAudioRef} type="file" accept="audio/*,.m4a,.opus" className="hidden" onChange={handleAudioPick} />
                  <button type="button" disabled={isLoading || isRecordingVoice} onClick={() => fileAudioRef.current?.click()} title="Joindre un message vocal" aria-label="Joindre un message vocal" className="min-h-11 min-w-11 rounded-xl border border-slate-200 bg-white text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-blue-300 disabled:opacity-40"><Volume2 className="mx-auto h-4 w-4" /></button>
                  <input
                    ref={fileImageRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleImagePick}
                  />
                  <input
                    ref={fileVideoRef}
                    type="file"
                    accept="video/*"
                    className="hidden"
                    onChange={handleVideoPick}
                  />
                  <button
                    type="button"
                    onClick={() => fileImageRef.current?.click()}
                    className="p-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 text-slate-600 dark:text-slate-300"
                    title="Joindre une photo de document (DAO, PPM, PV, garantie)"
                  >
                    <ImageIcon className="w-4 h-4" />
                  </button>
                </div>

                <div className="min-w-0 flex-1 relative">
                  <input
                    type="text"
                    value={inputText}
                    disabled={isRecordingVoice}
                    onChange={(e) => { setInputText(e.target.value); }}
                    placeholder={
                      isListening
                        ? `Parlez maintenant, ${activeTutor.name} transcrit votre question…`
                        : `Posez votre question à ${activeTutor.name}…`
                    }
                    className={`w-full bg-white dark:bg-slate-800 border rounded-xl px-3.5 py-2.5 text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                      isListening
                        ? 'border-rose-400 ring-2 ring-rose-400/30'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                  />
                </div>

                <button
                  type="button"
                  onClick={() => isRecordingVoice ? stopVoiceRecord('send') : startVoiceRecord()}
                  disabled={isLoading}
                  className={`p-2.5 rounded-xl border font-bold transition ${
                    isRecordingVoice
                      ? 'bg-rose-600 text-white border-rose-600 animate-pulse'
                      : 'bg-blue-600 border-blue-600 text-white hover:bg-blue-700'
                  }`}
                  title={isRecordingVoice ? 'Envoyer le vocal' : 'Enregistrer une question vocale'}
                  aria-label={isRecordingVoice ? 'Envoyer le vocal' : 'Enregistrer une question vocale'}
                >
                  {isRecordingVoice ? <Send className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>

                <button
                  type="submit"
                  disabled={(!inputText.trim() && !previewMedia) || isLoading || isRecordingVoice}
                  className="px-3.5 sm:px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs sm:text-sm flex items-center gap-1.5 shadow-md transition"
                >
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline">Demander</span>
                </button>
              </form>


            </div>
          </div>
        </div>

        {/* =================================================================== */}
        {/* OVERLAY APPEL VOCAL DIRECT AUX TUTRICES VIRTUELLES                  */}
        {/* =================================================================== */}
        {isCallActive && !isVideoCallActive && (
          <div className="absolute inset-0 z-40 bg-slate-950/95 backdrop-blur-md flex flex-col items-center justify-between p-4 sm:p-6 text-white overflow-y-auto">
            {/* Sélecteur de tutrice en haut de l'appel */}
            <div className="w-full max-w-2xl flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                {VIRTUAL_TUTORS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => startCall(t.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold border transition shrink-0 ${
                      selectedVoice === t.id
                        ? 'bg-emerald-500 text-white border-emerald-300 shadow-md'
                        : 'bg-white/10 text-white/80 border-white/15 hover:bg-white/20'
                    }`}
                  >
                    {t.name}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={endCall}
                className="px-3 py-1.5 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-black flex items-center gap-1"
              >
                <PhoneOff className="w-3.5 h-3.5" /> Raccrocher
              </button>
            </div>

            {/* Centre : Avatar de la Tutrice & Sous-titres temps réel */}
            <div className="flex flex-col items-center my-auto py-4 max-w-xl w-full text-center">
              <div className="relative mb-3">
                <AishaAvatar motionMode={presentation.motion} facialExpressions={presentation.facialExpressions} handGestures={presentation.handGestures}
                  isSpeaking={isSpeaking}
                  isListening={isListening || isRecordingVoice}
                  isLoading={isLoading}
                  emotion={effectiveTutorEmotion}
                  tutorPersona={selectedVoice}
                  size="call"
                />
                <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 px-3 py-0.5 rounded-full bg-emerald-500 text-white text-[11px] font-black shadow-md whitespace-nowrap">
                  {isCallConnecting
                    ? 'Connexion en cours…'
                    : isSpeaking
                    ? `${activeTutor.name} vous parle…`
                    : isRecordingVoice || isListening
                    ? 'À votre écoute…'
                    : 'Appel Vocal Actif'}
                </span>
              </div>

              <h4 className="font-black text-lg sm:text-xl mt-2">{activeTutor.name}</h4>
              <p className="text-xs text-cyan-300 font-semibold">{activeTutor.title}</p>
              <p className="text-xs text-white/70 font-mono mt-1">
                {formatCallTime(callSeconds)} • {isRecordingVoice || isListening ? 'Micro en écoute' : 'Appuyez sur Parler pour activer le micro'}
              </p>

              {/* Réponse vocale en direct ou dernière réponse */}
              <div className="w-full mt-4 p-3.5 rounded-2xl bg-white/10 border border-white/15 text-xs sm:text-sm text-cyan-100 leading-relaxed max-h-36 overflow-y-auto">
                {isLoading ? (
                  <span className="inline-flex items-center gap-2 text-amber-300 font-bold">
                    <Loader2 className="w-4 h-4 animate-spin" /> {activeTutor.name} analyse votre question…
                  </span>
                ) : spokenSubtitle ? (
                  `« ${spokenSubtitle} »`
                ) : (
                  `« Bonjour ! Cliquez sur "Parler à ${activeTutor.name}", choisissez une question rapide ou écrivez votre question ci-dessous. »`
                )}
              </div>

              {/* Questions rapides cliquables pendant l'appel */}
              <div className="w-full mt-3 flex flex-wrap items-center justify-center gap-1.5">
                {activeCategoryObj.questions.slice(0, 3).map((q, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSendMessage(q)}
                    disabled={isLoading}
                    className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-emerald-500/30 border border-white/20 text-[11px] text-white font-semibold transition"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            {/* Bas de l'appel : Saisie vocale OU écrite directe + contrôles d'appel */}
            <div className="w-full max-w-xl space-y-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!inCallQuestionText.trim()) return;
                  const q = inCallQuestionText.trim();
                  setInCallQuestionText('');
                  handleSendMessage(q);
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={inCallQuestionText}
                  disabled={isRecordingVoice}
                  onChange={(e) => setInCallQuestionText(e.target.value)}
                  placeholder={`Parlez au micro ou tapez votre question en direct à ${activeTutor.name}…`}
                  className="flex-1 px-4 py-2.5 rounded-full bg-white/10 border border-white/20 text-white placeholder-white/50 text-xs sm:text-sm focus:outline-none focus:border-emerald-400"
                />
                <button
                  type="submit"
                  disabled={!inCallQuestionText.trim() || isLoading}
                  className="px-4 py-2.5 rounded-full bg-emerald-500 hover:bg-emerald-600 disabled:opacity-40 text-white font-black text-xs flex items-center gap-1.5 shrink-0"
                >
                  <Send className="w-3.5 h-3.5" /> Envoyer
                </button>
              </form>

              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    if (isRecordingVoice) {
                      stopVoiceRecord('send');
                    } else if (isListening) {
                      stopListening();
                    } else {
                      startVoiceRecord();
                    }
                  }}
                  className={`px-5 py-3 rounded-full border font-black text-xs flex items-center gap-2 shadow-lg transition ${
                    isListening || isRecordingVoice
                      ? 'bg-emerald-500 border-emerald-300 text-white animate-pulse'
                      : 'bg-white text-slate-950 border-white hover:bg-emerald-50'
                  }`}
                >
                  <Mic className="w-4 h-4" />
                  <span>
                    {isRecordingVoice
                      ? `Envoyer mon Voice (${recordingSeconds}s)`
                      : isListening
                      ? 'Je vous écoute… (cliquez pour arrêter)'
                      : `Parler à ${activeTutor.name}`}
                  </span>
                </button>

                {isSpeaking && (
                  <button
                    type="button"
                    onClick={stopSpeaking}
                    className="px-4 py-3 rounded-full bg-amber-500/30 border border-amber-400/50 text-amber-200 text-xs font-bold flex items-center gap-1.5"
                  >
                    <Pause className="w-4 h-4" /> Interrompre
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setIsCallActive(false);
                    startVideoCall(selectedVoice);
                  }}
                  className="px-4 py-3 rounded-full bg-blue-600/80 hover:bg-blue-600 border border-blue-400/40 text-white text-xs font-bold flex items-center gap-1.5"
                  title="Passer en appel Visio"
                >
                  <Video className="w-4 h-4" /> Mode Visio
                </button>

                <button
                  type="button"
                  onClick={endCall}
                  className="px-5 py-3 rounded-full bg-rose-600 hover:bg-rose-700 text-white font-black text-xs flex items-center gap-1.5 shadow-lg"
                  title="Raccrocher"
                >
                  <PhoneOff className="w-4 h-4" /> Raccrocher
                </button>
              </div>
            </div>
          </div>
        )}

        {/* =================================================================== */}
        {/* OVERLAY VISIO PLEIN ÉCRAN AVEC LES TUTRICES VIRTUELLES              */}
        {/* =================================================================== */}
        {isVideoCallActive && (
          <div className="absolute inset-0 z-40 bg-slate-950 flex flex-col min-h-0 overflow-hidden">
            {/* Scène principale Visio HD */}
            <div className="flex-1 min-h-0 relative bg-slate-950 overflow-hidden flex items-center justify-center">
              <TutorVideoPlayer onSegmentEnd={tutorVideo.advance} onPlaybackStart={tutorVideo.prefetchNext} onAutoplayBlocked={tutorVideo.handleAutoplayBlocked} onProgress={setExplanationVideoProgress} persona={selectedVoice} showPresentation={false} state={tutorVideo.state} onStop={tutorVideo.stop} onAudioOnly={tutorVideo.listenWithoutVideo} onRetry={tutorVideo.retry}>
              <AishaAvatar motionMode={presentation.motion} facialExpressions={presentation.facialExpressions} handGestures={presentation.handGestures}
                isSpeaking={isSpeaking}
                isListening={isListening || isRecordingVoice}
                isLoading={isLoading}
                emotion={effectiveTutorEmotion}
                tutorPersona={selectedVoice}
                variant="visio"
                className="w-full h-full"
              />
              </TutorVideoPlayer>
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-transparent to-slate-950/60 pointer-events-none z-10" />

              {/* Barre supérieure Visio : Statut + Sélecteur des 4 Tutrices + Quitter */}
              <div className="absolute top-3 left-3 right-3 sm:top-4 sm:left-4 sm:right-4 z-20 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full">
                  <div className="px-3 py-1.5 rounded-full bg-slate-950/80 backdrop-blur-md text-white text-xs font-bold flex items-center gap-2 border border-white/15 shrink-0 shadow-lg">
                    <span
                      className={`w-2.5 h-2.5 rounded-full ${
                        isCallConnecting
                          ? 'bg-amber-400 animate-ping'
                          : isSpeaking
                          ? 'bg-cyan-400 animate-pulse'
                          : isListening || isRecordingVoice
                          ? 'bg-rose-400 animate-ping'
                          : 'bg-emerald-400 animate-pulse'
                      }`}
                    />
                    <span>
                      {activeTutor.name} • Visio HD • {formatCallTime(callSeconds)}
                    </span>
                    <span className="hidden md:inline text-[10px] text-cyan-300 font-semibold">
                      ({activeTutor.specialty})
                    </span>
                  </div>

                  {VIRTUAL_TUTORS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => startVideoCall(t.id)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition shrink-0 ${
                        selectedVoice === t.id
                          ? 'bg-blue-600 text-white border-blue-400 shadow-md'
                          : 'bg-slate-950/70 text-white/80 border-white/15 hover:bg-white/20'
                      }`}
                    >
                      {t.name}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => startCall(selectedVoice)}
                    className="px-2.5 py-1.5 rounded-full bg-slate-950/75 hover:bg-slate-900 text-white text-[11px] font-bold border border-white/15 flex items-center gap-1"
                    title="Passer en appel audio uniquement"
                  >
                    <Phone className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="hidden sm:inline">Mode Audio</span>
                  </button>
                  <button
                    type="button"
                    onClick={endCall}
                    className="p-2 rounded-full bg-rose-600 hover:bg-rose-700 text-white border border-white/15 shadow-lg"
                    title="Fermer la Visio"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Zone centrale basse : Sous-titres en direct, statut d'écoute/analyse & questions rapides */}
              <div className="absolute bottom-3 left-3 right-32 sm:bottom-4 sm:left-6 sm:right-44 z-20 flex flex-col items-start sm:items-center sm:mx-auto sm:max-w-2xl gap-2">
                <div className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-950/85 backdrop-blur-md border border-white/15 text-white text-xs sm:text-sm leading-relaxed shadow-2xl max-h-28 overflow-y-auto">
                  {isCallConnecting ? (
                    <span className="inline-flex items-center gap-2 text-amber-300 font-bold">
                      <Loader2 className="w-4 h-4 animate-spin" /> Connexion Visio HD avec {activeTutor.name}…
                    </span>
                  ) : isLoading ? (
                    <span className="inline-flex items-center gap-2 text-amber-300 font-bold">
                      <Loader2 className="w-4 h-4 animate-spin" /> {isTutorWarming ? 'Le moteur se réveille. Votre question est conservée pendant le démarrage.' : `${activeTutor.name} analyse votre question et prépare sa réponse…`}
                    </span>
                  ) : (isListening || isRecordingVoice) && liveVoiceTranscript ? (
                    <span className="text-emerald-300 font-semibold">
                      🎙️ Vous dites : « {liveVoiceTranscript} »
                    </span>
                  ) : spokenSubtitle ? (
                    <span>« {spokenSubtitle} »</span>
                  ) : (
                    <span className="text-slate-300">
                      « Bonjour ! Cliquez sur "Parler", choisissez une question rapide ou écrivez votre question ci-dessous. »
                    </span>
                  )}
                </div>

                {/* Questions rapides cliquables directement en Visio */}
                <div className="hidden sm:flex flex-wrap items-center justify-center gap-1.5 w-full">
                  {activeCategoryObj.questions.slice(0, 3).map((q, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleSendMessage(q)}
                      disabled={isLoading}
                      className="px-2.5 py-1 rounded-full bg-slate-950/80 hover:bg-blue-600/80 border border-white/20 text-[11px] text-white font-semibold transition truncate max-w-[240px]"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>

              {/* Fenêtre Retour Caméra Apprenant (PIP en bas à droite) */}
              <div className="absolute bottom-3 right-3 sm:bottom-4 sm:right-4 z-20 w-24 h-28 sm:w-36 sm:h-28 rounded-2xl overflow-hidden border-2 border-white/40 shadow-2xl bg-slate-900">
                <video
                  ref={localVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className={
                    isCameraOff || !hasCameraStream
                      ? 'hidden'
                      : 'w-full h-full object-cover -scale-x-100'
                  }
                />
                {(isCameraOff || !hasCameraStream) && (
                  <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-b from-slate-800 to-slate-950 text-white p-2 text-center">
                    {currentProfile.avatarUrl ? (
                      <img
                        src={currentProfile.avatarUrl}
                        alt={currentProfile.name}
                        className="w-9 h-9 sm:w-10 sm:h-10 rounded-full object-cover border border-white/30 mb-1"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <User className="w-6 h-6 text-slate-500 mb-1" />
                    )}
                    <span className="text-[10px] font-bold truncate max-w-full">
                      {currentProfile.name ? currentProfile.name.split(' ')[0] : 'Vous'}
                    </span>
                    <span className="text-[11px] text-emerald-400 font-semibold flex items-center gap-1 mt-0.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      {isCameraOff ? 'Caméra coupée' : 'Caméra indisponible'}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Barre de contrôle inférieure Visio */}
            <div className="shrink-0 p-2.5 sm:p-3.5 bg-slate-900 border-t border-white/10 flex flex-col sm:flex-row items-center justify-center gap-2 z-20">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!inCallQuestionText.trim()) return;
                  const q = inCallQuestionText.trim();
                  setInCallQuestionText('');
                  handleSendMessage(q);
                }}
                className="flex items-center gap-2 w-full sm:max-w-md"
              >
                <input
                  type="text"
                  value={inCallQuestionText}
                  disabled={isRecordingVoice}
                  onChange={(e) => setInCallQuestionText(e.target.value)}
                  placeholder={`Poser une question en direct à ${activeTutor.name}…`}
                  className="flex-1 px-3.5 py-2 rounded-full bg-white/10 border border-white/20 text-white placeholder-white/50 text-xs focus:outline-none focus:border-blue-400"
                />
                <button
                  type="submit"
                  disabled={!inCallQuestionText.trim() || isLoading}
                  className="px-3.5 py-2 rounded-full bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white font-bold text-xs flex items-center gap-1 shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Envoyer</span>
                </button>
              </form>

              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (isRecordingVoice) {
                      stopVoiceRecord('send');
                    } else if (isListening) {
                      stopListening();
                    } else {
                      startVoiceRecord();
                    }
                  }}
                  className={`px-4 py-2 rounded-full border font-bold text-xs flex items-center gap-1.5 transition ${
                    isListening || isRecordingVoice
                      ? 'bg-emerald-600 border-emerald-400 text-white animate-pulse'
                      : 'bg-white text-slate-950 border-white hover:bg-blue-50'
                  }`}
                >
                  <Mic className="w-4 h-4" />
                  <span>
                    {isRecordingVoice
                      ? `Envoyer (${recordingSeconds}s)`
                      : isListening
                      ? 'Écoute en cours…'
                      : `Parler à ${activeTutor.name.split(' ').pop()}`}
                  </span>
                </button>

                {isSpeaking && (
                  <button
                    type="button"
                    onClick={stopSpeaking}
                    className="px-3 py-2 rounded-full bg-amber-500/25 border border-amber-400/50 text-amber-200 text-xs font-bold flex items-center gap-1"
                    title="Interrompre la voix du tuteur"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    <span>Stop voix</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={toggleCamera}
                  className={`p-2 rounded-full border transition ${
                    isCameraOff
                      ? 'bg-rose-600/80 border-rose-500 text-white'
                      : 'bg-white/10 border-white/15 text-white hover:bg-white/20'
                  }`}
                  title={isCameraOff ? 'Activer ma caméra' : 'Désactiver ma caméra'}
                >
                  {isCameraOff ? <VideoOff className="w-4 h-4" /> : <Video className="w-4 h-4" />}
                </button>

                <button
                  type="button"
                  onClick={endCall}
                  className="px-4 py-2 rounded-full bg-rose-600 hover:bg-rose-700 text-white font-black text-xs flex items-center gap-1.5 shadow-lg"
                >
                  <PhoneOff className="w-4 h-4" /> Quitter
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
