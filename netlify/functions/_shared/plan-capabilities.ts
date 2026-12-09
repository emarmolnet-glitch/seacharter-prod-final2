export interface PlanCapabilities {
  planCode: string;
  planLabel: string;
  allowedModules: string[];
  canPublishCargo: boolean;
  canViewOwnerResponses: boolean;
  canViewOwnKyc: boolean;
  canAccessCalculator: boolean;
  canAccessDataBridge: boolean;
  canAccessLandCharter: boolean;
  canAccessOtherModules: boolean;
  priceEurPerMonth: number;
  estimationLimitsNote?: string;
}

export const CARGO_PUBLISHER_60: PlanCapabilities = {
  planCode: 'CARGO_PUBLISHER_60',
  planLabel: 'Plan Publicación de Cargas (60 €/mes)',
  allowedModules: ['SHIPPER'],
  canPublishCargo: true,
  canViewOwnerResponses: true,
  canViewOwnKyc: true,
  canAccessCalculator: false,
  canAccessDataBridge: false,
  canAccessLandCharter: false,
  canAccessOtherModules: false,
  priceEurPerMonth: 60,
  estimationLimitsNote: 'Publicación de requerimientos de carga y recepción de ofertas de armadores. Acceso a Calculadora, DataBridge y herramientas avanzadas restringido.',
};

export const CHARTERER_BASIC: PlanCapabilities = {
  planCode: 'CHARTERER_BASIC',
  planLabel: 'Plan Fletador Básico (149 €/mes)',
  allowedModules: ['*'],
  canPublishCargo: true,
  canViewOwnerResponses: true,
  canViewOwnKyc: true,
  canAccessCalculator: true,
  canAccessDataBridge: true,
  canAccessLandCharter: false,
  canAccessOtherModules: true,
  priceEurPerMonth: 149,
  estimationLimitsNote: 'Hasta 25 cálculos de viaje y estimaciones SPOT mensuales.',
};

export const CHARTERER_PRO: PlanCapabilities = {
  planCode: 'CHARTERER_PRO',
  planLabel: 'Plan Fletador PRO (299 €/mes)',
  allowedModules: ['*'],
  canPublishCargo: true,
  canViewOwnerResponses: true,
  canViewOwnKyc: true,
  canAccessCalculator: true,
  canAccessDataBridge: true,
  canAccessLandCharter: true,
  canAccessOtherModules: true,
  priceEurPerMonth: 299,
  estimationLimitsNote: 'Cálculos de viaje ilimitados, DataBridge, radar AIS y optimización de estiba.',
};

export const CHARTERER_ENTERPRISE: PlanCapabilities = {
  planCode: 'CHARTERER_ENTERPRISE',
  planLabel: 'Plan Fletador Enterprise (599 €/mes)',
  allowedModules: ['*'],
  canPublishCargo: true,
  canViewOwnerResponses: true,
  canViewOwnKyc: true,
  canAccessCalculator: true,
  canAccessDataBridge: true,
  canAccessLandCharter: true,
  canAccessOtherModules: true,
  priceEurPerMonth: 599,
  estimationLimitsNote: 'Acceso total sin restricciones, API directa y soporte dedicado.',
};

/**
 * Resuelve las capacidades activas para una organización fletadora/cargadora.
 * Por defecto asigna CARGO_PUBLISHER_60 si no tiene un plan superior activo.
 */
export function resolveChartererPlanCapabilities(org: any): PlanCapabilities {
  const planCode = String(
    org?.subscription_plan ||
    org?.subscriptionPlan ||
    org?.plan_code ||
    org?.planCode ||
    ''
  ).toUpperCase();

  if (planCode === 'CHARTERER_ENTERPRISE' || planCode === 'ENTERPRISE' || org?.org_type === 'ADMIN' || org?.orgType === 'ADMIN') {
    return CHARTERER_ENTERPRISE;
  }
  if (planCode === 'CHARTERER_PRO' || planCode === 'PRO') {
    return CHARTERER_PRO;
  }
  if (planCode === 'CHARTERER_BASIC' || planCode === 'BASIC') {
    return CHARTERER_BASIC;
  }

  // Por defecto: Plan Publicación de Cargas (60 €/mes)
  return CARGO_PUBLISHER_60;
}
