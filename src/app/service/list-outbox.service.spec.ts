import { TestBed } from '@angular/core/testing';
import { Firestore } from '@angular/fire/firestore';
import { ListOp, ListOutboxService } from './list-outbox.service';
import { UserService } from './user.service';
import { ToastService } from './toast.service';

describe('ListOutboxService', () => {
  let outbox: ListOutboxService;
  let toast: jasmine.SpyObj<ToastService>;
  const offline = () => Promise.reject(Object.assign(new Error('offline'), { code: 'unavailable' }));

  beforeEach(() => {
    localStorage.removeItem('bgglibrary.listOutbox');
    toast = jasmine.createSpyObj('ToastService', ['show', 'error']);
    TestBed.configureTestingModule({
      providers: [
        { provide: UserService, useValue: { getCurrentUid: () => 'u1' } },
        { provide: ToastService, useValue: toast },
        { provide: Firestore, useValue: {} },
      ],
    });
    outbox = TestBed.inject(ListOutboxService);
  });

  afterEach(() => localStorage.removeItem('bgglibrary.listOutbox'));

  it('keeps a change for later when the network fails, and shows it on top of the server copy', async () => {
    outbox.setRunner(offline);
    expect(await outbox.save({ kind: 'add', listId: 'l1', games: [{ id: 'g2', name: 'Azul' }] })).toBe('queued');
    expect(await outbox.save({ kind: 'played', listId: 'l1', id: 'g1', played: true })).toBe('queued');
    expect(outbox.pendingFor('l1')).toBe(2);
    const shown = outbox.applyTo('l1', [{ id: 'g1', name: 'Faiyum' }]);
    expect(shown.map(g => `${g.name}:${!!g.played}`)).toEqual(['Faiyum:true', 'Azul:false']);
    expect(JSON.parse(localStorage.getItem('bgglibrary.listOutbox')!).length).toBe(2);
  });

  it('sends waiting changes in order once online, and drops one the server refuses', async () => {
    outbox.setRunner(offline);
    await outbox.save({ kind: 'add', listId: 'l1', games: [{ id: 'g2', name: 'Azul' }] });
    await outbox.save({ kind: 'remove', listId: 'l1', ids: ['g9'] });
    const sent: string[] = [];
    let rejected = '';
    outbox.rejected$.subscribe(id => rejected = id);
    outbox.setRunner((op: ListOp) => {
      sent.push(op.kind);
      return op.kind === 'remove' ? Promise.reject(Object.assign(new Error('no'), { code: 'permission-denied' })) : Promise.resolve();
    });
    await outbox.flush();
    expect(sent).toEqual(['add', 'remove']);
    expect(outbox.pendingFor('l1')).toBe(0);
    expect(rejected).toBe('l1');
    expect(toast.error).toHaveBeenCalled();
  });

  it('rejects a real refusal right away instead of keeping it', async () => {
    outbox.setRunner(() => Promise.reject(Object.assign(new Error('no'), { code: 'permission-denied' })));
    await expectAsync(outbox.save({ kind: 'remove', listId: 'l1', ids: ['g1'] })).toBeRejected();
    expect(outbox.pendingFor('l1')).toBe(0);
  });
});
