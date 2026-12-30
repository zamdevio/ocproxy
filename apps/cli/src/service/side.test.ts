import { expect, test } from 'bun:test';
import { conflictLead, detectOcproxySide, doctorPortDetail, identifyOcproxyHealth, otherSide } from './side';

test('detects WSL2, WSL1, Windows, and plain Linux', () => {
  expect(
    detectOcproxySide({
      platform: 'linux',
      env: { WSL_DISTRO_NAME: 'Ubuntu' },
      kernel: '6.18.58.1-microsoft-standard-WSL2',
      hasWslInterop: true,
    }),
  ).toBe('wsl2');
  expect(
    detectOcproxySide({
      platform: 'linux',
      env: { WSL_DISTRO_NAME: 'Ubuntu' },
      kernel: '4.4.0-19041-Microsoft',
      hasWslInterop: true,
    }),
  ).toBe('wsl1');
  expect(detectOcproxySide({ platform: 'win32', env: {}, kernel: '', hasWslInterop: false })).toBe('win32');
  expect(detectOcproxySide({ platform: 'linux', env: {}, kernel: '6.8.0-generic', hasWslInterop: false })).toBe(
    'linux',
  );
  expect(detectOcproxySide({ platform: 'darwin', env: {}, kernel: '', hasWslInterop: false })).toBe('darwin');
});

test('names the other side only across Windows and WSL', () => {
  expect(otherSide('win32', 'wsl2')).toBe('WSL');
  expect(otherSide('wsl2', 'win32')).toBe('Windows');
  expect(otherSide('wsl2', 'wsl2')).toBeNull();
  expect(otherSide('linux', 'win32')).toBeNull();
});

test('selects the conflict message from the probe', () => {
  expect(conflictLead(7410, 'win32', { ocproxy: true, side: 'wsl2' })).toBe(
    'another ocproxy is using port 7410 from WSL',
  );
  expect(conflictLead(7410, 'wsl2', { ocproxy: true, side: 'win32' })).toBe(
    'another ocproxy is using port 7410 from Windows',
  );
  expect(conflictLead(7410, 'linux', { ocproxy: true, side: null })).toBe('another ocproxy is using port 7410');
  expect(conflictLead(7410, 'linux', null)).toBeNull();
});

test('identifies ocproxy from the health header or the exact body', () => {
  const headers = new Headers({ 'x-ocproxy': '1', 'x-ocproxy-side': 'wsl2' });
  expect(identifyOcproxyHealth({ ok: true }, headers)).toEqual({ ocproxy: true, side: 'wsl2' });
  expect(identifyOcproxyHealth({ ok: true }, new Headers())).toEqual({ ocproxy: true, side: null });
  expect(identifyOcproxyHealth({ ok: true, port: 7410 }, new Headers())).toBeNull();
});

test('doctor names the occupant and side', () => {
  expect(doctorPortDetail(7410, true, 'wsl2', null)).toBe('7410 free');
  expect(doctorPortDetail(7410, false, 'win32', { ocproxy: true, side: 'wsl2' })).toBe('7410 in use by ocproxy on WSL');
  expect(doctorPortDetail(7410, false, 'wsl2', { ocproxy: true, side: 'win32' })).toBe(
    '7410 in use by ocproxy on Windows',
  );
});
