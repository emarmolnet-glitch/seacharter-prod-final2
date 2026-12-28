import test from 'node:test';
import assert from 'node:assert/strict';

test('Runtime logic simulation of isSuperUserActive across roles and modes', () => {
  // Simulate the exact function from index.html
  function createEnvironment(initialRole, is60 = false, sessionKeys = {}) {
    const sessionStorage = new Map();
    const localStorage = new Map();

    sessionStorage.set('seacharter_account_role', initialRole);
    for (const [k, v] of Object.entries(sessionKeys)) {
      sessionStorage.set(k, v);
    }

    const window = {
      isCharterer60Mode: () => is60,
      getAccountRoleLock: () => sessionStorage.get('seacharter_account_role') || 'broker'
    };

    function isSuperUserActive() {
      try {
        if (typeof window !== 'undefined' && typeof window.isCharterer60Mode === 'function' && window.isCharterer60Mode()) {
          return false;
        }
        const storedRole = (typeof window !== 'undefined' && typeof window.getAccountRoleLock === 'function')
          ? window.getAccountRoleLock()
          : (sessionStorage.get('seacharter_account_role') || localStorage.get('seacharter_account_role') || '');
        const accountRole = String(storedRole || '').toLowerCase();

        if (accountRole === 'super_admin') {
          return true;
        }

        if (accountRole === 'broker' || accountRole === 'owner' || accountRole === 'charterer') {
          return false;
        }

        const isSuper = (
          sessionStorage.get('seacharter_is_superadmin') === 'true' ||
          (sessionStorage.get('seacharter_user_role') || '').toUpperCase() === 'SUPER_ADMIN' ||
          String(sessionStorage.get('seacharter_user_email') || '').toLowerCase() === 'chartering@chartercorepro.com'
        );

        return Boolean(isSuper);
      } catch (_) {
        return false;
      }
    }

    return { window, sessionStorage, localStorage, isSuperUserActive };
  }

  // 1. Broker mode
  {
    const env = createEnvironment('broker');
    assert.equal(env.isSuperUserActive(), false, 'Broker mode must return false (hidden)');
  }

  // 2. Owner mode
  {
    const env = createEnvironment('owner');
    assert.equal(env.isSuperUserActive(), false, 'Owner mode must return false (hidden)');
  }

  // 3. Charterer mode
  {
    const env = createEnvironment('charterer');
    assert.equal(env.isSuperUserActive(), false, 'Charterer mode must return false (hidden)');
  }

  // 4. Charterer 60€ mode
  {
    const env = createEnvironment('super_admin', true);
    assert.equal(env.isSuperUserActive(), false, 'Mode 60 must return false');
  }

  // 5. Super User mode (super_admin)
  {
    const env = createEnvironment('super_admin');
    assert.equal(env.isSuperUserActive(), true, 'Super User mode must return true (visible)');
  }

  // 6. Super User who switched to broker mode
  {
    const env = createEnvironment('broker', false, { seacharter_is_superadmin: 'true' });
    assert.equal(env.isSuperUserActive(), false, 'Super user actively switched to broker mode must hide Options');
  }

  // 7. Super User who switched to owner mode
  {
    const env = createEnvironment('owner', false, { seacharter_is_superadmin: 'true' });
    assert.equal(env.isSuperUserActive(), false, 'Super user actively switched to owner mode must hide Options');
  }

  // 8. Super User switching back to super_admin
  {
    const env = createEnvironment('broker', false, { seacharter_is_superadmin: 'true' });
    assert.equal(env.isSuperUserActive(), false);
    env.sessionStorage.set('seacharter_account_role', 'super_admin');
    assert.equal(env.isSuperUserActive(), true, 'Switching back to super_admin restores Options visibility');
  }
});
