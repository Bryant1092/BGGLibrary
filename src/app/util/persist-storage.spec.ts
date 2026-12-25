import { keepStorage } from './persist-storage';

describe('keepStorage', () => {
  it('never throws and answers true or false', async () => {
    const r = await keepStorage();
    expect(typeof r).toBe('boolean');
  });
  it('does not ask when already kept', async () => {
    const persist = jasmine.createSpy('persist').and.resolveTo(true);
    spyOnProperty(navigator, 'storage', 'get').and.returnValue({ persisted: () => Promise.resolve(true), persist } as unknown as StorageManager);
    expect(await keepStorage()).toBeTrue();
    expect(persist).not.toHaveBeenCalled();
  });
  it('asks when not kept yet', async () => {
    const persist = jasmine.createSpy('persist').and.resolveTo(true);
    spyOnProperty(navigator, 'storage', 'get').and.returnValue({ persisted: () => Promise.resolve(false), persist } as unknown as StorageManager);
    expect(await keepStorage()).toBeTrue();
    expect(persist).toHaveBeenCalled();
  });
  it('answers false when the browser has no storage manager', async () => {
    spyOnProperty(navigator, 'storage', 'get').and.returnValue(undefined as unknown as StorageManager);
    expect(await keepStorage()).toBeFalse();
  });
});
