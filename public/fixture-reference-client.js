(function (root) {
    const short = value => /^RDM\/\d{4}-\d{4}$/i.test(String(value || '').trim());
    let pending = null;
    let retryCount = 0;
    const maxRetries = 3;
    let circuitBroken = false;
    let lastFixtureRefRequestAt = 0;
    let autoAttemptCount = 0;
    const AUTO_COOLDOWN_MS = 5000;

    function isOwnerModeActive(targetRoot) {
        try {
            const role = String(
                targetRoot.sessionStorage?.getItem('seacharter_user_role')
                || targetRoot.sessionStorage?.getItem('seacharter_account_role')
                || targetRoot.localStorage?.getItem('seacharter_user_role')
                || targetRoot.localStorage?.getItem('seacharter_account_role')
                || targetRoot.State?.role
                || targetRoot.State?.userRole
                || ''
            ).trim().toUpperCase();

            if (role === 'OWNER' || role === 'OWN') return true;

            const view = String(targetRoot.currentView || targetRoot.globalViewMode || '').trim().toUpperCase();
            if (view === 'OWNER' || view === 'OWN' || view === 'PORTAL-ARMADOR') return true;

            const ownerSection = targetRoot.document?.getElementById('view-owner');
            if (ownerSection && !ownerSection.classList.contains('hidden') && ownerSection.style.display !== 'none') {
                return true;
            }
        } catch (_) {}
        return false;
    }

    async function ensure(identity) {
        if (circuitBroken || retryCount >= maxRetries) {
            return '';
        }
        try {
            const response = await root.fetch('/api/fixture-reference', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ identity })
            });

            if (!response.ok) {
                retryCount++;
                if (response.status === 503 || retryCount >= maxRetries) {
                    circuitBroken = true;
                }
                return '';
            }

            const data = await response.json();
            if (!short(data?.reference)) {
                retryCount++;
                if (retryCount >= maxRetries) {
                    circuitBroken = true;
                }
                return '';
            }

            retryCount = 0;
            return data.reference.toUpperCase();
        } catch (error) {
            retryCount++;
            if (error?.status === 503 || error?.statusCode === 503 || retryCount >= maxRetries) {
                circuitBroken = true;
            }
            return '';
        }
    }

    function create(force = false) {
        const options = typeof force === 'object' && force !== null
            ? force
            : { force: Boolean(force), userInitiated: false };
        const isUserInitiated = Boolean(options.userInitiated);
        const isForce = Boolean(options.force);

        if (circuitBroken || retryCount >= maxRetries) {
            return '';
        }

        const existingRef = (root.currentFixtureRef && String(root.currentFixtureRef).trim())
            || (typeof root.ContractRefManager?.getCurrentReference === 'function' ? root.ContractRefManager.getCurrentReference() : '')
            || (root.activeProjectRef && String(root.activeProjectRef).trim())
            || (root.State?.activeReference && String(root.State.activeReference).trim())
            || (typeof root.sessionStorage !== 'undefined' ? (root.sessionStorage.getItem('active_contract_ref') || root.sessionStorage.getItem('active_project_ref') || root.sessionStorage.getItem('current_fixture_ref')) : '')
            || '';

        const hasValidExistingRef = Boolean(
            existingRef &&
            String(existingRef).trim() &&
            String(existingRef).trim() !== '—' &&
            String(existingRef).trim() !== '-'
        );

        // Si ya existe una referencia válida en memoria/URL/storage y no es userInitiated, devolverla sin llamar a red
        if (!isUserInitiated && hasValidExistingRef) {
            return String(existingRef).trim().toUpperCase();
        }

        // 1. BLOQUEAR AUTOGENERACIÓN DE EXPEDIENTES EN MODO ARMADOR (OWNER / OWN)
        if (!isUserInitiated && isOwnerModeActive(root)) {
            return '';
        }

        if (root.document?.body?.classList?.contains('seacharter-unauth-locked')) {
            return '';
        }

        // 2. CORTAFUEGOS FÍSICO (COOLDOWN + TOPE ANTI-ESCALERA)
        const now = Date.now();
        if (!isUserInitiated) {
            if (now - lastFixtureRefRequestAt < AUTO_COOLDOWN_MS) {
                return hasValidExistingRef ? String(existingRef).trim().toUpperCase() : '';
            }
            if (autoAttemptCount >= 1) {
                return hasValidExistingRef ? String(existingRef).trim().toUpperCase() : '';
            }
        }

        if (root.__inFlightFixtureRefPromise || pending) {
            return hasValidExistingRef ? String(existingRef).trim().toUpperCase() : '';
        }

        if (!pending) {
            if (!isUserInitiated) {
                lastFixtureRefRequestAt = now;
                autoAttemptCount++;
            }
            const initialReference = (!isForce && existingRef) ? existingRef : (root.State?.activeReference || root.activeProjectRef || '');
            // UUID is only an internal idempotency key, never a commercial reference.
            const uuid = (root.crypto && typeof root.crypto.randomUUID === 'function')
                ? root.crypto.randomUUID()
                : 'idemp-' + Date.now();

            pending = ensure(uuid).then(reference => {
                if (!reference) return '';
                const currentReference = (root.currentFixtureRef && String(root.currentFixtureRef).trim())
                    || (typeof root.ContractRefManager?.getCurrentReference === 'function' ? root.ContractRefManager.getCurrentReference() : '')
                    || root.State?.activeReference
                    || root.activeProjectRef
                    || '';

                if (!force && currentReference && String(currentReference).trim() && String(currentReference).trim() !== '—' && String(currentReference).trim() !== '-') {
                    return currentReference;
                }

                const manager = root.ContractRefManager;
                manager?.setActiveContractRef?.(reference);
                if (root.State) Object.assign(root.State, { estimationId: reference, activeReference: reference, activeProjectRef: reference });
                root.activeProjectRef = reference;
                root.currentFixtureRef = reference;
                const input = root.document?.getElementById('quick-ref');
                if (input) input.value = reference;
                root.dispatchEvent?.(new CustomEvent('contract-reference:changed', { detail: { reference, activeProjectRef: reference } }));
                return reference;
            }).catch(() => {
                // Gestione silenciosa de errores: dejar referencia como vacia sin bloquear la app
                return '';
            }).finally(() => {
                pending = null;
                root.__inFlightFixtureRefPromise = null;
            });

            root.__inFlightFixtureRefPromise = pending;
        }
        // Synchronous callers wait for the reference-changed event; no fabricated reference is displayed.
        return '';
    }

    root.FixtureReferenceService = {
        ensure,
        create,
        isShort: short,
        getRetryCount: () => retryCount,
        isCircuitBroken: () => circuitBroken,
        resetCircuitBreaker: () => {
            retryCount = 0;
            circuitBroken = false;
            autoAttemptCount = 0;
            lastFixtureRefRequestAt = 0;
        }
    };
})(globalThis);
