import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDatabase } from '../helpers/test-db';
import { SqliteSettingsRepository } from '../../src/main/database/repositories/settings.repository';
import { AppLockSecurityService } from '../../src/main/services/security/app-lock.service';

describe('App Lock Security & Master PIN (Task 5.3 / KEY-149)', () => {
  let db: ReturnType<typeof createTestDatabase>;
  let settingsRepo: SqliteSettingsRepository;
  let service: AppLockSecurityService;

  beforeEach(() => {
    db = createTestDatabase();
    settingsRepo = new SqliteSettingsRepository(db);
    service = new AppLockSecurityService(settingsRepo);
  });

  describe('Master PIN Management', () => {
    it('sets and verifies Master PIN with PBKDF2 verification', () => {
      service.setMasterPin('1234');
      const isValid = service.verifyMasterPin('1234');
      assert.equal(isValid, true);
    });

    it('rejects incorrect PIN input', () => {
      service.setMasterPin('5678');
      const isValid = service.verifyMasterPin('0000');
      assert.equal(isValid, false);
    });

    it('enforces minimum 4-digit PIN length requirement', () => {
      assert.throws(() => service.setMasterPin('12'), /at least 4 digits/);
    });

    it('clears configured Master PIN', () => {
      service.setMasterPin('9876');
      assert.equal(service.getLockConfig().hasPin, true);

      service.clearMasterPin();
      assert.equal(service.getLockConfig().hasPin, false);
      assert.equal(service.verifyMasterPin('9876'), false);
    });
  });

  describe('Lock Configuration & State', () => {
    it('persists lock settings updates', () => {
      service.setLockConfig({
        enabled: true,
        lockTimeoutMinutes: 30,
        lockPrivateShelvesOnly: true,
      });

      const config = service.getLockConfig();
      assert.equal(config.enabled, true);
      assert.equal(config.lockTimeoutMinutes, 30);
      assert.equal(config.lockPrivateShelvesOnly, true);
    });

    it('transitions between locked and unlocked states', () => {
      service.setLockConfig({ enabled: true });
      service.lock('manual');

      let state = service.getLockState();
      assert.equal(state.isLocked, true);
      assert.equal(state.reason, 'manual');

      service.unlock();
      state = service.getLockState();
      assert.equal(state.isLocked, false);
    });

    it('is never turned on without a way to open it, and the only way is not removed (KEY-500)', async () => {
      service.getBiometricCapability = async () => ({ available: false, provider: 'Windows Hello', platform: 'win32', status: 'Unavailable' });
      await assert.rejects(service.changeConfig({ enabled: true }), /no-way-to-open/u);
      service.setMasterPin('1234');
      assert.equal((await service.changeConfig({ enabled: true, hasPin: false } as never)).enabled, true);
      await assert.rejects(service.removePin(), /last-way/u);
      assert.equal((await service.changeConfig({ enabled: false, lockTimeoutMinutes: -3 })).lockTimeoutMinutes, 15);
      assert.equal(await service.removePin(), true);
      service.getBiometricCapability = async () => ({ available: true, provider: 'Windows Hello', platform: 'win32', status: 'Available' });
      assert.equal((await service.changeConfig({ enabled: true })).enabled, true);
    });

    it('nothing about the lock changes while it is on', async () => {
      service.setMasterPin('1234');
      await service.changeConfig({ enabled: true });
      service.lock('manual');
      await assert.rejects(service.changeConfig({ enabled: false }), /locked/u);
      await assert.rejects(service.removePin(), /locked/u);
      assert.throws(() => service.setMasterPin('0000'), /locked/u);
      assert.equal(service.verifyMasterPin('1234'), true);
      assert.equal((await service.changeConfig({ enabled: false })).enabled, false);
    });

    it('wrong PINs lead to a wait that a restart does not end', () => {
      service.setMasterPin('1234');
      for (let i = 0; i < 4; i++) assert.equal(service.verifyMasterPin('0000'), false);
      assert.equal(service.getLockState().retryAt, 0);
      assert.equal(service.verifyMasterPin('0000'), false);
      assert.ok(service.getLockState().retryAt! > Date.now() + 25_000);
      assert.equal(service.verifyMasterPin('1234'), false, 'not even the right one during the wait');
      const restarted = new AppLockSecurityService(settingsRepo);
      assert.equal(restarted.verifyMasterPin('1234'), false);
      settingsRepo.set('app_lock:failures', { count: 5, until: Date.now() - 1 });
      assert.equal(restarted.verifyMasterPin('1234'), true);
      assert.equal(restarted.getLockState().retryAt, 0);
    });

    it('locks after inactivity, not after a while of use', async () => {
      const here = { hidden: false, awaySeconds: 0 };
      service.setMasterPin('1234');
      await service.changeConfig({ enabled: true, lockTimeoutMinutes: 15 });
      service.unlock();
      assert.equal(service.checkIdle(14 * 60, here), false);
      assert.equal(service.checkIdle(15 * 60, here), true);
      assert.equal(service.getLockState().reason, 'idle_timeout');
      service.unlock();
      await service.changeConfig({ lockTimeoutMinutes: 0 });
      assert.equal(service.checkIdle(9999, { hidden: false, awaySeconds: 30 }), false);
      assert.equal(service.checkIdle(0, { hidden: false, awaySeconds: 60 }), true);
      service.unlock();
      assert.equal(service.checkIdle(0, { hidden: true, awaySeconds: 1 }), true);
    });

    it('resolves OS biometric capabilities without throwing', async () => {
      const capability = await service.getBiometricCapability();
      assert.ok(capability);
      assert.ok(typeof capability.available === 'boolean');
      assert.ok(capability.platform);
    });
  });
});
