import { InstallService } from './install.service';

// Real user agents (Dec 2026). iOS 26 Safari freezes the OS at 18_x on purpose.
const UA = {
  iphoneSafari26: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1',
  ipadSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Safari/605.1.15',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.7499.92 Mobile/15E148 Safari/604.1',
  androidChrome: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36',
  samsung: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36',
  firefoxAndroid: 'Mozilla/5.0 (Android 15; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0',
  instagram: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 400.0.0',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Safari/605.1.15',
};

describe('InstallService.helpFor', () => {
  const h = InstallService.helpFor;
  it('Safari on iPhone (iOS 26 frozen user agent) gets the Safari steps', () => expect(h(UA.iphoneSafari26, 5, false)).toBe('ios'));
  it('iPad (reports as a Mac, has touch) gets the Safari steps', () => expect(h(UA.ipadSafari, 5, false)).toBe('ios'));
  it('Chrome on iPhone gets its own steps', () => expect(h(UA.iphoneChrome, 5, false)).toBe('ios-chrome'));
  it('Android Chrome with the install event gets the button', () => expect(h(UA.androidChrome, 5, true)).toBe('android-button'));
  it('Android Chrome without the event gets menu steps', () => expect(h(UA.androidChrome, 5, false)).toBe('android-chrome'));
  it('Samsung Internet gets Samsung steps', () => expect(h(UA.samsung, 5, false)).toBe('samsung'));
  it('Samsung Internet that does send the event still gets the button', () => expect(h(UA.samsung, 5, true)).toBe('android-button'));
  it('Firefox on Android gets Firefox steps', () => expect(h(UA.firefoxAndroid, 5, false)).toBe('firefox-android'));
  it('in-app browsers are told to open Safari or Chrome', () => expect(h(UA.instagram, 5, false)).toBe('in-app-browser'));
  it('a Mac without touch shows no card', () => expect(h(UA.macSafari, 0, false)).toBe('none'));
});
