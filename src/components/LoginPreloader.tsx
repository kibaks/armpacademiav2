import React from 'react';
import { ArmpLogo } from './ArmpLogo';
import './LoginPreloader.css';

export function LoginPreloader({ visible, message = 'Connexion réussie' }: { visible: boolean; message?: string }) {
  if (!visible) return null;
  return (
    <div className="login-preloader" role="status" aria-live="polite" aria-label={message}>
      <div className="login-preloader__logo">
        <ArmpLogo size="2xl" />
      </div>
      <div className="flex flex-col items-center">
        <p className="login-preloader__text">{message}</p>
        <div className="login-preloader__dots" aria-hidden="true">
          <span /><span /><span />
        </div>
      </div>
    </div>
  );
}
