/** localStorage key of the measurement decision. */
export const CONSENT_STORAGE_KEY = 'cltc-consent'

/**
 * Bump to re-ask everyone after a material change to what we measure.
 * v2 (2026-12): Clarity session recordings were added, so everyone is asked again.
 */
export const CONSENT_VERSION = 2

/**
 * Script en línea para `<head>`. Hace que el aviso de cookies pueda venir en el HTML.
 *
 * El aviso aparecía recién cuando Vue montaba. En un teléfono eran 4 o 5 segundos, y como su texto
 * era el bloque más grande de muchas páginas, ése era su LCP. El servidor no sabe quién ya decidió:
 * lo manda siempre, y este script lo oculta (`consent-known`) a quien ya eligió.
 *
 * También atiende los botones hasta que Vue monta. Guarda la elección donde la lee `useConsent` y
 * la deja en `window.__consentChoice`, para que la medición registre el evento.
 */
export const consentBootScript = `(function(){var h=document.documentElement,k='${CONSENT_STORAGE_KEY}',v=${CONSENT_VERSION};`
  + `function done(){h.classList.add('consent-known')}`
  + `try{var s=JSON.parse(localStorage.getItem(k));if(s&&s.v===v&&(s.choice==='granted'||s.choice==='denied'))done()}catch(e){}`
  + `document.addEventListener('click',function(e){`
  + `var b=!window.__consentLive&&e.target&&e.target.closest&&e.target.closest('[data-consent]');if(!b)return;`
  + `var c=b.getAttribute('data-consent');window.__consentChoice=c;`
  + `try{localStorage.setItem(k,JSON.stringify({v:v,choice:c,at:new Date().toISOString()}))}catch(e){}done()},true)})()`

/** Sin JavaScript no se mide nada y los botones no andan: el aviso sobra. */
export const consentNoscriptCss = '.consent{display:none}'

declare global {
  interface Window {
    /** Vue ya atiende los botones del aviso. */
    __consentLive?: boolean
    /** Lo que eligió la persona antes de que Vue montara. */
    __consentChoice?: 'granted' | 'denied'
  }
}
