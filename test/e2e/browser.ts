/**
 * Navegador de las pruebas e2e (SPEC §6.2: Chrome/Edge, Firefox y Safari).
 * BROWSER=chromium (por defecto, con el Chrome instalado o CHROME_PATH),
 * firefox o webkit (el motor de Safari; en Linux necesita las dependencias
 * de Ubuntu, ver `playwright install --with-deps webkit`).
 */
import { chromium, firefox, webkit, type Browser } from 'playwright-core';

export type BrowserName = 'chromium' | 'firefox' | 'webkit';

export const BROWSER = (process.env.BROWSER ?? 'chromium') as BrowserName;

export function launchBrowser(): Promise<Browser> {
  switch (BROWSER) {
    case 'firefox':
      // Sin proxy: si el entorno define http_proxy, Firefox lo usa incluso para
      // 127.0.0.1 (Chrome no), y el proxy se come los headers COOP/COEP.
      return firefox.launch({ firefoxUserPrefs: { 'network.proxy.type': 0 } });
    case 'webkit':
      return webkit.launch();
    default:
      return chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome' });
  }
}
