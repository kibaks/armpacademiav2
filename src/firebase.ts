import { normalizeStorageUrls } from '../shared/storageUrls';
import { operationsApi } from './lib/operationsApi';
import { initializeApp, getApps } from 'firebase/app';
import { 
  getAuth, 
  signInWithCustomToken,
  signOut, 
  GoogleAuthProvider,
  signInWithPopup,
  updateProfile as updateAuthProfile,
  onAuthStateChanged,
  User as FirebaseUser
} from 'firebase/auth';
import { 
  getFirestore, 
  doc, 
  getDoc, 
  setDoc, 
  updateDoc, 
  collection, 
  getDocs, 
  query, 
  where,
  deleteDoc,
  getDocFromServer,
  onSnapshot
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { profileWriteData } from './utils/profileMediaSync';
import { mergeAssessmentAnswers, splitAssessmentAnswers } from '../shared/publicCourseCatalog';
import {
  UserProfile,
  TrainingRequest,
  CgpmpAccountCreationRequest,
  DispatchedCredentialEmail,
  UserRole,
  CourseModule,
  SocialPost,
  CourseQAItem,
  StudioVideoItem,
  QuizBankItem,
  SavedAnalyticsReport
} from './types';
import { DEMO_PROFILES, PME_DEMO_ACCOUNTS, INITIAL_CGPMP_ACCOUNT_REQUESTS } from './data/initialData';

// Initialize Firebase App
const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];

// CRITICAL: The app will break without firebaseConfig.firestoreDatabaseId
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
googleProvider.addScope('email');
googleProvider.addScope('profile');
if (typeof window !== 'undefined') {
  const origin = window.location.hostname;
  if (origin.includes('vercel.app')) {
    console.info('[Firebase Auth] Origin:', window.location.origin, '— doit être dans Firebase Console → Authentication → Settings → Authorized domains. Si “not authorized”, ajoutez', origin);
  }
}

// Error handling as required by Firebase Integration Skill
export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  if(auth.currentUser)window.dispatchEvent(new CustomEvent('academia-limited-service',{detail:{uid:auth.currentUser.uid}}));
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Connection validation on boot
export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firebase connection: client is offline or connecting.');
    }
    return false;
  }
}

// Build initial profile helper
export function buildDefaultProfile(uid: string, email: string, name: string, role: UserRole = 'cgpmp_member'): UserProfile {
  const { placementScore: _demoScore, levelKey: _demoLevelKey, ...base } = DEMO_PROFILES[role] || DEMO_PROFILES['cgpmp_member'];
  return {
    ...base,
    id: uid,
    email: email || base.email,
    name: name || base.name,
    role: role,
    level: 'Non évalué',
    roleTitle: base.roleTitle,
    institution: base.institution,
    completedModulesCount: 0,
    certificationsCount: 0,
    offlineDownloads: [],
    completedCourseIds: [],
    courseProgress: {},
    completedLessonsByCourse: {},
    quizScoresByCourse: {},
    notesByCourse: {},
    studyHoursHistory: [],
    totalStudyMinutes: 0,
    streakDays: 0,
    galleryPhotos: [],
    certificates: [],
    whatsappNotifications: true,
    tutorReminders: true,
    emailNotifications: true
  };
}

// Fetch all user profiles for institutional analytics & trainer seguimiento
export async function fetchAllUserProfilesFromFirestore(): Promise<UserProfile[]> {
  if (!auth.currentUser) return [];
  const result = await operationsApi('/profiles');
  return result.profiles;
}

// Custom Courses persistence
export async function saveCustomCourseToFirestore(course: CourseModule): Promise<void> {
  if (!auth.currentUser) throw new Error('Connexion requise pour publier un module.');
  const path = `courses/${course.id}`;
  try {
    // The public document keeps the questions; the private key keeps answers and explanations.
    const { course: publicCourse, answerKey } = splitAssessmentAnswers(course);
    await setDoc(doc(db, 'courses', course.id), JSON.parse(JSON.stringify({ ...publicCourse, authorId: course.authorId || auth.currentUser.uid })), { merge: true });
    await setDoc(doc(db, 'courseAnswerKeys', course.id), { answers: answerKey, updatedAt: new Date().toISOString(), updatedBy: auth.currentUser.uid });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchCustomCoursesFromFirestore(): Promise<CourseModule[]> {
  const path = 'courses';
  try {
    const snap = await getDocs(collection(db, 'courses'));
    const list: CourseModule[] = [];
    snap.forEach(d => list.push(normalizeStorageUrls(d.data()) as CourseModule));
    // Authors and administrators reload their private answer keys to edit assessments.
    const user = auth.currentUser;
    if (!user) return list;
    const role = (await user.getIdTokenResult().catch(() => null))?.claims?.role;
    const admin = role === 'super_admin' || role === 'dfat_admin';
    return Promise.all(list.map(async course => {
      if (!admin && course.authorId !== user.uid) return course;
      try {
        const key = await getDoc(doc(db, 'courseAnswerKeys', course.id));
        return key.exists() ? mergeAssessmentAnswers(course, key.data().answers) : course;
      } catch { return course; }
    }));
  } catch (error) {
    console.warn('Could not fetch custom courses from Firestore:', error);
    throw error;
  }
}

// Social Feed Posts persistence
export async function savePostToFirestore(post: SocialPost): Promise<void> {
  if (!auth.currentUser) return;
  const path = `posts/${post.id}`;
  try {
    // Strip undefined fields for Firestore compatibility
    const clean = JSON.parse(JSON.stringify(post));
    await setDoc(doc(db, 'posts', post.id), clean, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchPostsFromFirestore(): Promise<SocialPost[]> {
  if (!auth.currentUser) return [];
  const path = 'posts';
  try {
    const snap = await getDocs(collection(db, 'posts'));
    const list: SocialPost[] = [];
    snap.forEach(d => list.push(normalizeStorageUrls(d.data()) as SocialPost));
    return list.sort((a, b) => (b.createdAt || b.id).localeCompare(a.createdAt || a.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deletePostFromFirestore(postId: string): Promise<void> {
  if (!auth.currentUser) return;
  const path = `posts/${postId}`;
  try {
    await deleteDoc(doc(db, 'posts', postId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Course Q&A persistence
export async function saveCourseQAToFirestore(item: CourseQAItem): Promise<void> {
  if (!auth.currentUser) return;
  const path = `courseQA/${item.id}`;
  try {
    const clean = JSON.parse(JSON.stringify(item));
    await setDoc(doc(db, 'courseQA', item.id), clean, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchCourseQAFromFirestore(courseId: string): Promise<CourseQAItem[]> {
  if (!auth.currentUser) return [];
  const path = 'courseQA';
  try {
    const q = query(collection(db, 'courseQA'), where('courseId', '==', courseId));
    const snap = await getDocs(q);
    const list: CourseQAItem[] = [];
    snap.forEach(d => list.push(normalizeStorageUrls(d.data()) as CourseQAItem));
    return list.sort((a, b) => (b.createdAt || b.id).localeCompare(a.createdAt || a.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// Studio Videos persistence
export async function saveStudioVideoToFirestore(video: StudioVideoItem): Promise<void> {
  if (!auth.currentUser) return;
  const path = `studioVideos/${video.id}`;
  try {
    const clean = JSON.parse(JSON.stringify({ ...video, authorId: (video as any).authorId || auth.currentUser.uid }));
    await setDoc(doc(db, 'studioVideos', video.id), clean, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchStudioVideosFromFirestore(): Promise<StudioVideoItem[]> {
  if (!auth.currentUser) return [];
  const path = 'studioVideos';
  try {
    const snap = await getDocs(collection(db, 'studioVideos'));
    const list: StudioVideoItem[] = [];
    snap.forEach(d => list.push(normalizeStorageUrls(d.data()) as StudioVideoItem));
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// National Quiz Bank persistence
export async function saveQuizBankItemToFirestore(item: QuizBankItem): Promise<void> {
  if (!auth.currentUser) return;
  const path = `quizBank/${item.id}`;
  try {
    const clean = JSON.parse(JSON.stringify({ ...item, authorId: (item as any).authorId || auth.currentUser.uid }));
    await setDoc(doc(db, 'quizBank', item.id), clean, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchQuizBankFromFirestore(): Promise<QuizBankItem[]> {
  if (!auth.currentUser) return [];
  const path = 'quizBank';
  try {
    const snap = await getDocs(collection(db, 'quizBank'));
    const list: QuizBankItem[] = [];
    snap.forEach(d => list.push(normalizeStorageUrls(d.data()) as QuizBankItem));
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// Analytics Reports persistence
export async function saveAnalyticsReportToFirestore(report: SavedAnalyticsReport): Promise<void> {
  if (!auth.currentUser) return;
  const path = `analyticsReports/${report.id}`;
  try {
    const clean = JSON.parse(JSON.stringify(report));
    await setDoc(doc(db, 'analyticsReports', report.id), clean, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchAnalyticsReportsFromFirestore(): Promise<SavedAnalyticsReport[]> {
  if (!auth.currentUser) return [];
  const path = 'analyticsReports';
  try {
    const snap = await getDocs(collection(db, 'analyticsReports'));
    const list: SavedAnalyticsReport[] = [];
    snap.forEach(d => list.push(normalizeStorageUrls(d.data()) as SavedAnalyticsReport));
    return list.sort((a, b) => b.id.localeCompare(a.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// Tutor Conversation persistence
export async function saveTutorHistoryToFirestore(userId: string, messages: any[]): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== userId) return;
  const path = `tutorConversations/${userId}`;
  try {
    const cleanMsgs = JSON.parse(JSON.stringify(messages.slice(-40)));
    await setDoc(doc(db, 'tutorConversations', userId), {
      userId,
      messages: cleanMsgs,
      updatedAt: new Date().toISOString()
    }, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchTutorHistoryFromFirestore(userId: string): Promise<any[] | null> {
  if (!auth.currentUser || auth.currentUser.uid !== userId) return null;
  const path = `tutorConversations/${userId}`;
  try {
    const snap = await getDoc(doc(db, 'tutorConversations', userId));
    if (snap.exists()) {
      return normalizeStorageUrls(snap.data())?.messages || null;
    }
    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

// Fetch user profile from Firestore with fallback
export async function getOrInitUserProfile(user: FirebaseUser, fallbackRole: UserRole = 'cgpmp_member', verifiedFallback?:UserProfile): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  try {
    const userDocRef = doc(db, 'users', user.uid);
    let timer:ReturnType<typeof setTimeout>;
    const snap = await Promise.race([getDoc(userDocRef),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error('Profile source unavailable')),2500);})]).finally(()=>clearTimeout(timer!));

    if (snap.exists()) {
      const profile = normalizeStorageUrls(snap.data()) as UserProfile;
      const token = await user.getIdTokenResult();
      const privileged = ['super_admin', 'dfat_admin', 'formateur', 'armp_agent', 'dgcmp_agent'];
      if (privileged.includes(profile.role) && !token.claims.role) throw new Error('Les permissions Firebase du compte ne sont pas configurées. Contactez le superadministrateur.');
      return { ...profile, id: user.uid, role: token.claims.role as UserRole || (privileged.includes(profile.role) ? 'particulier' : profile.role) };
    } else {
      throw new Error('Complétez votre inscription pour créer votre profil.');
    }
  } catch (error) {
    const {authenticatedFetch}=await import('./lib/adminApi');
    let profile=verifiedFallback;
    if(!profile){const response=await authenticatedFetch('/api/auth/session');const session=await response.json();if(response.ok)profile=session.profile;}
    if(auth.currentUser===user && profile?.id===user.uid){
      const claims=await user.getIdTokenResult();
      if(profile.role!==claims.claims.role)throw new Error('Les permissions du compte ont changé. Reconnectez-vous.');
      window.dispatchEvent(new CustomEvent('academia-limited-service',{detail:{uid:user.uid}}));
      return normalizeStorageUrls(profile) as UserProfile;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export const LOCAL_REGISTERED_USERS_KEY = 'academia_registered_users_v1';

export function saveProfileToLocalRegistry(profile: UserProfile): void {
  if (typeof window === 'undefined' || !profile) return;
  try {
    const raw = localStorage.getItem(LOCAL_REGISTERED_USERS_KEY);
    const map: Record<string, UserProfile> = raw ? JSON.parse(raw) : {};
    if (profile.id) {
      map[`uid:${profile.id}`] = profile;
    }
    if (profile.email) {
      map[`email:${profile.email.trim().toLowerCase()}`] = profile;
    }
    localStorage.setItem(LOCAL_REGISTERED_USERS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export async function checkExistingRegisteredUser(params: {
  uid?: string | null;
  email?: string | null;
  knownProfiles?: Record<string, UserProfile>;
}): Promise<{
  exists: boolean;
  profile: UserProfile | null;
  source: 'firestore_uid' | 'firestore_email' | 'local_registry' | 'institutional_directory' | null;
}> {
  const cleanUid = params.uid?.trim() || '';
  const cleanEmail = params.email?.trim().toLowerCase() || '';

  // 1. Check Firestore by UID
  if (cleanUid && !cleanUid.startsWith('GOOGLE-USR-')) {
    try {
      const snap = await getDoc(doc(db, 'users', cleanUid));
      if (snap.exists()) {
        const found = normalizeStorageUrls(snap.data()) as UserProfile;
        saveProfileToLocalRegistry(found);
        return { exists: true, profile: found, source: 'firestore_uid' };
      }
    } catch {
      // Continue to email / local check
    }
  }

  // 2. Check Firestore by Email
  if (cleanEmail && cleanEmail.includes('@')) {
    try {
      const q = query(collection(db, 'users'), where('email', '==', cleanEmail));
      const qSnap = await getDocs(q);
      if (!qSnap.empty) {
        const found = normalizeStorageUrls(qSnap.docs[0].data()) as UserProfile;
        saveProfileToLocalRegistry(found);
        return { exists: true, profile: found, source: 'firestore_email' };
      }
    } catch {
      // Continue to local registry check if query is restricted
    }
  }

  // 3. Check Local Registered Users Registry & Active Session
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(LOCAL_REGISTERED_USERS_KEY);
      if (raw) {
        const map: Record<string, UserProfile> = JSON.parse(raw);
        if (cleanUid && map[`uid:${cleanUid}`]) {
          return { exists: true, profile: map[`uid:${cleanUid}`], source: 'local_registry' };
        }
        if (cleanEmail && map[`email:${cleanEmail}`]) {
          return { exists: true, profile: map[`email:${cleanEmail}`], source: 'local_registry' };
        }
      }
      const sessionRaw = localStorage.getItem('armp_session_profile');
      if (sessionRaw) {
        const sessionProf = JSON.parse(sessionRaw) as UserProfile;
        if (
          (cleanUid && sessionProf?.id === cleanUid) ||
          (cleanEmail && sessionProf?.email?.trim().toLowerCase() === cleanEmail)
        ) {
          return { exists: true, profile: sessionProf, source: 'local_registry' };
        }
      }
    } catch {
      // Ignore parse errors
    }
  }

  // 4. Check Known Profiles & Pre-registered PME / Institutional Directory by Email
  if (cleanEmail) {
    if (params.knownProfiles) {
      const matchKnown = Object.values(params.knownProfiles).find(
        (p) => p?.email?.trim().toLowerCase() === cleanEmail
      );
      if (matchKnown) {
        return { exists: true, profile: matchKnown, source: 'institutional_directory' };
      }
    }
    const matchPme = PME_DEMO_ACCOUNTS.find(
      (p) => p.email.trim().toLowerCase() === cleanEmail
    );
    if (matchPme) {
      return { exists: true, profile: matchPme, source: 'institutional_directory' };
    }
    const matchDemo = Object.values(DEMO_PROFILES).find(
      (p) => p.email.trim().toLowerCase() === cleanEmail
    );
    if (matchDemo) {
      return { exists: true, profile: matchDemo, source: 'institutional_directory' };
    }
  }

  return { exists: false, profile: null, source: null };
}

// Update user profile in Firestore
export async function syncUserProfileToFirestore(profile: UserProfile, patch?: Partial<UserProfile>): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== profile.id) {
    throw new Error('Une session Firebase correspondant au profil est requise.');
  }
  const path = `users/${profile.id}`;
  try {
    const userDocRef = doc(db, 'users', profile.id);
    const editable = profileWriteData(profile, patch);
    if (Object.keys(editable).length) await updateDoc(userDocRef, editable);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// Only confirmed server snapshots replace media; pending writes remain local to their save.
export function subscribeProfileMedia(uid: string, receive: (media: Partial<UserProfile>) => void, onError: () => void) {
  return onSnapshot(doc(db, 'users', uid), { includeMetadataChanges: true }, snapshot => {
    if (auth.currentUser?.uid !== uid || !snapshot.exists() || snapshot.metadata.hasPendingWrites || snapshot.metadata.fromCache) return;
    const data = normalizeStorageUrls(snapshot.data());
    receive({ avatarUrl: data.avatarUrl, coverUrl: data.coverUrl, mediaRevision: data.mediaRevision || 0 });
  }, onError);
}

// Save training request to Firestore
export async function saveTrainingRequestToFirestore(req: TrainingRequest): Promise<void> {
  if (!auth.currentUser) {
    return;
  }
  const path = `trainingRequests/${req.id}`;
  try {
    const docRef = doc(db, 'trainingRequests', req.id);
    await setDoc(docRef, req);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// Fetch training requests from Firestore
export async function fetchTrainingRequestsFromFirestore(): Promise<TrainingRequest[]> {
  if (!auth.currentUser) {
    return [];
  }
  const path = 'trainingRequests';
  try {
    const token = await auth.currentUser.getIdTokenResult();
    const q = ['super_admin','dfat_admin'].includes(token.claims.role as string) ? collection(db, 'trainingRequests') : query(collection(db, 'trainingRequests'), where('applicantEmail', '==', auth.currentUser.email));
    const querySnapshot = await getDocs(q);
    const requests: TrainingRequest[] = [];
    querySnapshot.forEach((docSnap) => {
      requests.push(normalizeStorageUrls(docSnap.data()) as TrainingRequest);
    });
    return requests;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// ============================================================================
// CGPMP ACCOUNT CREATION REQUESTS (SECRÉTAIRE PERMANENT + ACTE + MEMBRES + ARMP)
// ============================================================================
const LOCAL_CGPMP_ACCOUNT_REQS_KEY = 'academia_cgpmp_account_requests_v1';
const LOCAL_CGPMP_MEMBER_CREDS_KEY = 'academia_cgpmp_member_credentials_v1';

export interface CgpmpMemberStoredCredential {
  email: string;
  password: string;
  requestId: string;
  institution: string;
  fullName: string;
  roleInCell: string;
  matricule: string;
  documentRef: string;
  profile: UserProfile;
}

export function getLocalCgpmpAccountRequests(): CgpmpAccountCreationRequest[] {
  if (typeof window === 'undefined') return INITIAL_CGPMP_ACCOUNT_REQUESTS;
  try {
    const raw = localStorage.getItem(LOCAL_CGPMP_ACCOUNT_REQS_KEY);
    const saved: CgpmpAccountCreationRequest[] = raw ? JSON.parse(raw) : [];
    const map = new Map<string, CgpmpAccountCreationRequest>();
    saved.forEach((r) => map.set(r.id, r));
    INITIAL_CGPMP_ACCOUNT_REQUESTS.forEach((r) => {
      if (!map.has(r.id)) map.set(r.id, r);
    });
    return Array.from(map.values());
  } catch {
    return INITIAL_CGPMP_ACCOUNT_REQUESTS;
  }
}

export function saveLocalCgpmpAccountRequestsList(list: CgpmpAccountCreationRequest[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LOCAL_CGPMP_ACCOUNT_REQS_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota warnings
  }
}

export function saveCgpmpMemberCredentialToLocal(_cred: CgpmpMemberStoredCredential): void {
  if (typeof window !== 'undefined') localStorage.removeItem(LOCAL_CGPMP_MEMBER_CREDS_KEY);
}
export function getCgpmpMemberCredentialFromLocal(_email: string): CgpmpMemberStoredCredential | null {
  if (typeof window !== 'undefined') localStorage.removeItem(LOCAL_CGPMP_MEMBER_CREDS_KEY);
  return null;
}

export async function saveCgpmpAccountRequestToFirestore(req: CgpmpAccountCreationRequest): Promise<void> {
  if (!auth.currentUser) throw new Error('Connectez-vous avant de soumettre une demande CGPMP.');
  const clean = JSON.parse(JSON.stringify(req));
  clean.members = (clean.members || []).map(({ generatedPassword, ...member }: any) => member);
  if (clean.creationDocument?.fileDataUrl?.length > 150000) delete clean.creationDocument.fileDataUrl;
  await setDoc(doc(db, 'cgpmpAccountRequests', req.id), clean, { merge: true });
}

export async function fetchCgpmpAccountRequestsFromFirestore(): Promise<CgpmpAccountCreationRequest[]> {
  if (!auth.currentUser) return [];
  const user = auth.currentUser;
  const token = await user.getIdTokenResult();
  const source = ['super_admin', 'dfat_admin'].includes(token.claims.role as string)
    ? collection(db, 'cgpmpAccountRequests')
    : query(collection(db, 'cgpmpAccountRequests'), where('permanentSecretaryEmail', '==', user.email));
  const snap = await getDocs(source);
  if (auth.currentUser !== user) return [];
  return snap.docs.map(d => ({ ...normalizeStorageUrls(d.data()), id: d.id }) as CgpmpAccountCreationRequest);
}

export async function validateCgpmpAccountRequestByArmp(
  req: CgpmpAccountCreationRequest, _adminName: string, _adminNote?: string
): Promise<CgpmpAccountCreationRequest> {
  const { authenticatedFetch } = await import('./lib/adminApi');
  const response = await authenticatedFetch('/api/cgpmp/send-credentials-email', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestId: req.id })
  });
  const data = await response.json();
  if (!response.ok || !data.request) throw new Error(data.error || 'Création des comptes impossible.');
  saveLocalCgpmpAccountRequestsList([data.request, ...getLocalCgpmpAccountRequests().filter(r => r.id !== req.id)]);
  return data.request;
}

export async function rejectCgpmpAccountRequestByArmp(
  req: CgpmpAccountCreationRequest,
  adminName: string,
  reason: string
): Promise<CgpmpAccountCreationRequest> {
  const decidedAt = new Date().toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  const updatedReq: CgpmpAccountCreationRequest = {
    ...req,
    status: 'Rejeté par ARMP',
    validatedBy: adminName,
    armpAdminNote: reason || 'Document portant création de la cellule incomplet ou non conforme.',
    decidedAt
  };

  await saveCgpmpAccountRequestToFirestore(updatedReq);
  return updatedReq;
}

// Authentication Helpers
let backendAuthGeneration = 0;
let backendRestore: Promise<void> | null = null;

export async function firebaseRegisterUser(
  email: string,
  pass: string,
  name: string,
  role: UserRole,
  extraDetails?: Partial<UserProfile>
): Promise<UserProfile> {
  ++backendAuthGeneration;
  const session = await accountRequest('/auth/register', { email, password: pass, name, role, details: extraDetails });
  const credential = await signInWithCustomToken(auth, session.bridgeToken);
  return getLoginProfile(credential.user);
}

async function accountRequest(path: string, body: unknown) {
  const response = await fetch(`/api${path}`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Connexion indisponible.');
  return data;
}

export async function restoreBackendSession() {
  if (backendRestore) return backendRestore;
  const generation = backendAuthGeneration;
  backendRestore = (async () => {
    await auth.authStateReady();
    const response = await fetch('/api/auth/bridge', { method: 'POST', credentials: 'same-origin', signal: AbortSignal.timeout(15000) });
    if (generation !== backendAuthGeneration) return;
    if (response.status === 401) { await signOut(auth); return; }
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Restauration de session indisponible.');
    const current = auth.currentUser;
    const claims = await current?.getIdTokenResult();
    if (generation !== backendAuthGeneration) return;
    if (current?.uid === data.uid && claims?.claims.appSessionId === data.appSessionId && claims?.claims.role === data.role) return;
    await signInWithCustomToken(auth, data.bridgeToken);
  })().finally(() => { backendRestore = null; });
  return backendRestore;
}

async function exchangeGoogle(user: FirebaseUser) {
  const session = await accountRequest('/auth/google', { idToken: await user.getIdToken() });
  return (await signInWithCustomToken(auth, session.bridgeToken)).user;
}

async function getLoginProfile(user: FirebaseUser): Promise<UserProfile> {
  const { authenticatedFetch } = await import('./lib/adminApi');
  const response = await authenticatedFetch('/api/auth/session');
  const data = await response.json();
  if (auth.currentUser !== user) throw new Error('La session a changé.');
  if (data.code === 'MFA_REQUIRED' && data.mfaProfile?.id === user.uid) return data.mfaProfile as UserProfile;
  if (!response.ok) throw new Error(data.error || 'Vérification de session indisponible.');
  return getOrInitUserProfile(user, undefined, data.profile);
}

export async function firebaseLoginUser(email: string, pass: string): Promise<UserProfile> {
  ++backendAuthGeneration;
  const session = await accountRequest('/auth/login', { email: email.trim().toLowerCase(), password: pass });
  const credential = await signInWithCustomToken(auth, session.bridgeToken);
  return getLoginProfile(credential.user);
}

export async function firebaseGoogleLogin(): Promise<UserProfile> {
  ++backendAuthGeneration;
  const userCredential = await signInWithPopup(auth, googleProvider);
  return await getLoginProfile(await exchangeGoogle(userCredential.user));
}

export async function firebaseGoogleAuthenticate(
  knownProfiles?: Record<string, UserProfile>
): Promise<{
  uid: string;
  email: string;
  displayName: string;
  photoURL: string | null;
  existingProfile: UserProfile | null;
  isNewAccount: boolean;
  existingSource?: string | null;
}> {
  ++backendAuthGeneration;
  const userCredential = await signInWithPopup(auth, googleProvider);
  const user = await exchangeGoogle(userCredential.user);
  const { authenticatedFetch } = await import('./lib/adminApi');
  const response = await authenticatedFetch('/api/auth/session');
  const session = await response.json();
  if (auth.currentUser !== user) throw new Error('La session a changé.');
  if (!response.ok && !['MFA_REQUIRED', 'PROFILE_REQUIRED'].includes(session.code)) throw new Error(session.error || 'Vérification de session indisponible.');
  const profile = session.code === 'MFA_REQUIRED' ? session.mfaProfile as UserProfile : response.ok ? await getOrInitUserProfile(user,undefined,session.profile) : null;
  const check = { exists: !!profile, profile, source: 'firebase_session' };
  if (check.exists && check.profile) {
    return {
      uid: user.uid,
      email: user.email || check.profile.email || '',
      displayName: user.displayName || check.profile.name || '',
      photoURL: user.photoURL || check.profile.avatarUrl || null,
      existingProfile: check.profile,
      isNewAccount: false,
      existingSource: check.source
    };
  }
  return {
    uid: user.uid,
    email: user.email || '',
    displayName: user.displayName || user.email?.split('@')[0] || '',
    photoURL: user.photoURL || null,
    existingProfile: null,
    isNewAccount: true,
    existingSource: null
  };
}

export async function saveGoogleRegisteredProfile(params: {
  uid: string;
  email: string;
  name: string;
  role: UserRole;
  photoURL?: string | null;
  extraDetails?: Partial<UserProfile>;
}): Promise<UserProfile> {
  if (!auth.currentUser || auth.currentUser.uid !== params.uid) throw new Error('Une connexion Google réelle est requise.');
  const session = await accountRequest('/auth/profile', { name: params.name, role: params.role, details: params.extraDetails });
  const credential = await signInWithCustomToken(auth, session.bridgeToken);
  return getLoginProfile(credential.user);
}

export async function firebaseResetPassword(email: string): Promise<void> {
  await accountRequest('/auth/password/request', { email });
}

export async function firebaseLogout(): Promise<void> {
  ++backendAuthGeneration;
  await accountRequest('/auth/logout', {});
  await signOut(auth);
}

export async function deleteCustomCourseFromFirestore(id: string): Promise<void> {
  if (!auth.currentUser) throw new Error('Connexion requise.');
  await deleteDoc(doc(db, 'courses', id));
}
