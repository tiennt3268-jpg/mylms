import { createHash } from 'node:crypto';

const sha256 = text => createHash('sha256').update(text).digest('hex');
export const quitHash = sha256;

// The exam file for Safe Exam Browser (SEB). Its settings follow from the signed token alone, so the server can work out
// the Config Key again: SHA-256 of the settings as JSON, with the names in alphabetical order. Keep that order.
// shortcut: no URL filter, so a link inside a PDF case file can leave the exam. Add URLFilterRules once tested in SEB.
export function sebExam({ origin, quit }, token) {
  const settings = {
    allowQuit: true,
    hashedQuitPassword: quit,
    quitURL: origin + '/api/seb/quit',
    removeBrowserProfile: false, // keeps unsent answers if SEB has to be restarted
    sebConfigPurpose: 0,
    sendBrowserExamKey: true,
    startURL: origin + '/#seb=' + token
  };
  const value = v => typeof v === 'boolean' ? `<${v}/>` : typeof v === 'number' ? `<integer>${v}</integer>` : `<string>${v}</string>`;
  return {
    configKey: sha256(JSON.stringify(settings)),
    file: '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n'
      + Object.entries(settings).map(([key, v]) => `<key>${key}</key>${value(v)}\n`).join('') + '</dict></plist>\n'
  };
}

// SEB hashes an address together with the Config Key. Pages read that hash from its JavaScript interface (x-mylms-seb,
// for the start page); SEB for Windows also adds a header to every request, for the address requested.
export function provesSeb(request, { origin, configKey }) {
  const { pathname, search } = new URL(request.url);
  return request.headers.get('x-mylms-seb') === sha256(origin + '/' + configKey)
    || request.headers.get('x-safeexambrowser-configkeyhash') === sha256(origin + pathname + search + configKey);
}
