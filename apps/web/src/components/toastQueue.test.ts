import { expect, test } from 'bun:test';
import { pushToast } from './toastQueue';

test('a fourth toast drops the oldest and keeps three', () => {
  const first = pushToast([], { id: '1', message: 'one', type: 'success' });
  const second = pushToast(first, { id: '2', message: 'two', type: 'success' });
  const third = pushToast(second, { id: '3', message: 'three', type: 'success' });
  const fourth = pushToast(third, { id: '4', message: 'four', type: 'error' });
  expect(fourth.map((toast) => toast.id)).toEqual(['2', '3', '4']);
});
