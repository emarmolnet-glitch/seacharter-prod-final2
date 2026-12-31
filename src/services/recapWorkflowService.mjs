/**
 * Client Service for Closed-Loop Fixture Recap & Charter Party Workflow
 * Endpoint: /api/v1/recap-workflow
 */

const RECAP_WORKFLOW_ENDPOINT = '/api/v1/recap-workflow';

function buildHeaders(options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  if (options.role) {
    headers['x-role'] = options.role;
  }
  if (options.userId) {
    headers['x-user-id'] = options.userId;
    headers['Authorization'] = `Bearer ${options.userId}`;
  } else if (typeof window !== 'undefined') {
    const activeUid = window.currentUser?.id || window.currentUser?.userId || sessionStorage?.getItem('seacharter_user_id') || localStorage?.getItem('seacharter_user_id') || '';
    if (activeUid && activeUid !== '11111111-1111-1111-1111-111111111111') {
      headers['x-user-id'] = activeUid;
      headers['Authorization'] = `Bearer ${activeUid}`;
    }
  }
  if (options.organizationId) {
    headers['x-organization-id'] = options.organizationId;
  }

  return headers;
}

async function requestWorkflow(method, url, body = null, options = {}) {
  const reqInit = {
    method,
    headers: buildHeaders(options),
    credentials: options.credentials || 'include',
  };

  if (body && (method === 'POST' || method === 'PATCH' || method === 'PUT')) {
    reqInit.body = JSON.stringify(body);
  }

  const response = await fetch(url, reqInit);
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const errorMsg = data?.error || `Error ${response.status}: ${response.statusText}`;
    const err = new Error(errorMsg);
    err.status = response.status;
    err.data = data;
    throw err;
  }

  if (data?.workflow && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      window.dispatchEvent(new CustomEvent('seacharter:recap-workflow-updated', { detail: data.workflow }));
    } catch (e) {
      console.warn('[recapWorkflowService] Notice dispatching recap-workflow-updated event:', e);
    }
  }

  return data;
}

/**
 * Fetch recap workflows with commercial isolation filters
 * @param {Object} params - { fixture_id, inquiry_id, id, role, broker_user_id }
 * @param {Object} options
 */
export async function fetchRecapWorkflows(params = {}, options = {}) {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      search.set(k, String(v));
    }
  }

  const qs = search.toString();
  const url = qs ? `${RECAP_WORKFLOW_ENDPOINT}?${qs}` : RECAP_WORKFLOW_ENDPOINT;

  return requestWorkflow('GET', url, null, {
    ...options,
    role: params.role || options.role,
  });
}

/**
 * Phase 1: Charterer submits operating & legal details
 */
export async function submitChartererDetails(payload = {}, options = {}) {
  return requestWorkflow('POST', RECAP_WORKFLOW_ENDPOINT, {
    action: 'submit_charterer_details',
    ...payload,
    role: payload.role || 'CHARTERER',
  }, options);
}

/**
 * Phase 2: Broker reviews and transmits terms to Owner for recap proposal
 */
export async function brokerSendToOwner(payload = {}, options = {}) {
  return requestWorkflow('POST', RECAP_WORKFLOW_ENDPOINT, {
    action: 'broker_send_to_owner',
    ...payload,
    role: payload.role || 'BROKER',
  }, options);
}

/**
 * Phase 3: Owner nominates vessel & submits final recap conditions
 */
export async function ownerSubmitFinalRecap(payload = {}, options = {}) {
  const inquiryId = payload.inquiry_id || payload.inquiryId || options.inquiry_id || options.inquiryId;
  return requestWorkflow('POST', RECAP_WORKFLOW_ENDPOINT, {
    action: 'owner_submit_final_recap',
    ...payload,
    ...(inquiryId ? { inquiry_id: inquiryId } : {}),
    role: payload.role || 'OWNER',
  }, options);
}

/**
 * Phase 4: Broker consolidates and sends final Fixture Recap to Charterer
 */
export async function brokerSendFinalToCharterer(payload = {}, options = {}) {
  return requestWorkflow('POST', RECAP_WORKFLOW_ENDPOINT, {
    action: 'broker_send_final_to_charterer',
    ...payload,
    role: payload.role || 'BROKER',
  }, options);
}

/**
 * Phase 5: Charterer accepts recap (or requests minor revision)
 */
export async function chartererAcceptRecap(payload = {}, options = {}) {
  return requestWorkflow('POST', RECAP_WORKFLOW_ENDPOINT, {
    action: 'charterer_accept_recap',
    ...payload,
    role: payload.role || 'CHARTERER',
  }, options);
}

/**
 * Phase 6: Broker (or Owner in direct channel) generates draft Charter Party & sends for double verification
 */
export async function brokerGenerateAndSendCp(payload = {}, options = {}) {
  const role = payload.role || options.role || 'BROKER';
  return requestWorkflow('POST', RECAP_WORKFLOW_ENDPOINT, {
    action: 'broker_generate_and_send_cp',
    ...payload,
    role,
  }, {
    ...options,
    role,
  });
}

/**
 * Phase 7: Party (Owner or Charterer) digitally verifies or remarks C/P draft
 */
export async function partyVerifyCp(payload = {}, options = {}) {
  return requestWorkflow('POST', RECAP_WORKFLOW_ENDPOINT, {
    action: 'party_verify_cp',
    ...payload,
    role: payload.role || (payload.party === 'OWNER' ? 'OWNER' : 'CHARTERER'),
  }, options);
}

/**
 * Phase 8: Broker (or Owner in direct channel) executes and issues final Charter Party upon double verification
 */
export async function brokerIssueFinalCp(payload = {}, options = {}) {
  const role = payload.role || options.role || 'BROKER';
  return requestWorkflow('POST', RECAP_WORKFLOW_ENDPOINT, {
    action: 'broker_issue_final_cp',
    ...payload,
    role,
  }, {
    ...options,
    role,
  });
}

/**
 * Phase 9: Optional email dispatch via Resend with mailto fallback
 */
export async function dispatchWorkflowEmail(payload = {}, options = {}) {
  return requestWorkflow('POST', RECAP_WORKFLOW_ENDPOINT, {
    action: 'dispatch_email',
    ...payload,
  }, options);
}

export default {
  fetchRecapWorkflows,
  submitChartererDetails,
  brokerSendToOwner,
  ownerSubmitFinalRecap,
  brokerSendFinalToCharterer,
  chartererAcceptRecap,
  brokerGenerateAndSendCp,
  partyVerifyCp,
  brokerIssueFinalCp,
  dispatchWorkflowEmail,
};
