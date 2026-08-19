import { describe, expect, it } from 'vitest';
import { pickModel } from '../api/_gemini';

/**
 * Model names change often, so the app resolves one from the live ListModels
 * response rather than trusting a hardcoded string. These cases pin down the
 * preference order against the shapes that response plausibly takes.
 */
describe('choosing a Gemini model from what the key can actually call', () => {
  it('prefers a flash-class text model', () => {
    expect(pickModel(['gemini-2.5-pro', 'gemini-2.5-flash', 'embedding-001'])).toBe('gemini-2.5-flash');
  });

  it('prefers the newest generation available', () => {
    expect(pickModel(['gemini-2.0-flash', 'gemini-3.0-flash', 'gemini-2.5-flash'])).toBe('gemini-3.0-flash');
  });

  it('never picks a non-text model', () => {
    expect(pickModel(['embedding-001', 'imagen-4.0', 'veo-3.0', 'gemini-3.0-pro'])).toBe('gemini-3.0-pro');
    expect(pickModel(['gemini-2.5-flash-image', 'gemini-2.5-flash'])).toBe('gemini-2.5-flash');
  });

  it('prefers a stable alias over a preview or a dated snapshot', () => {
    expect(pickModel(['gemini-2.5-flash-preview', 'gemini-2.5-flash'])).toBe('gemini-2.5-flash');
    expect(pickModel(['gemini-2.5-flash-001', 'gemini-2.5-flash'])).toBe('gemini-2.5-flash');
  });

  it('still returns something when only dated builds exist', () => {
    expect(pickModel(['gemini-2.5-flash-001', 'gemini-2.5-pro-002'])).toBe('gemini-2.5-flash-001');
  });

  it('returns undefined for an empty list', () => {
    expect(pickModel([])).toBeUndefined();
  });
});
