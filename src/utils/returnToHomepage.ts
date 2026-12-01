// Leave authentication for the public portal; this never creates an authenticated session.
export function returnToHomepage() {
  localStorage.setItem('armp_active_tab', 'accueil');
  sessionStorage.removeItem('academia-session-locked');
  window.location.assign('/');
}
