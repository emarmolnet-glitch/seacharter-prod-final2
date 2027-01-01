import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  fetchNegotiation,
  submitFirmOffer,
  submitCounterOffer,
  acceptOnSubs,
  liftSubjects,
  closeNegotiation,
} from '../services/negotiationService.mjs';
import { useCommercialPortalLang, tPortal } from '../i18n/commercialPortalI18n.mjs';
import { notifyApp } from '../utils/appNotifier.mjs';

const VALIDITY_PRESETS = [
  { label: '30m', minutes: 30 },
  { label: '1h', minutes: 60 },
  { label: '2h', minutes: 120 },
  { label: '4h', minutes: 240 },
  { label: '24h', minutes: 1440 },
];

const DEFAULT_SUBJECTS = [
  'STEM',
  'Aprobación Receptores',
  'Aprobación Embarcadores',
  'KYC / Vetting Limpio',
];

export default function LiveNegotiationDrawer({
  isOpen,
  onClose,
  cargo,
  userRole = 'BROKER',
  onFixed,
}) {
  const { lang } = useCommercialPortalLang();

  const [negotiation, setNegotiation] = useState(null);
  const [rounds, setRounds] = useState([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [activeTab, setActiveTab] = useState('counter'); // 'counter' | 'on_subs' | 'close'

  // Time ticker state
  const [timeRemaining, setTimeRemaining] = useState({
    diffMs: 0,
    hours: 0,
    minutes: 0,
    seconds: 0,
    isExpired: false,
  });

  // Form states
  const [freightRate, setFreightRate] = useState('');
  const [freightBasis, setFreightBasis] = useState('PMT');
  const [currency, setCurrency] = useState('USD');
  const [demurrageRate, setDemurrageRate] = useState('');
  const [laytimeTerms, setLaytimeTerms] = useState('');
  const [laycanText, setLaycanText] = useState('');
  const [subjectsText, setSubjectsText] = useState('');
  const [validityMinutes, setValidityMinutes] = useState(60);
  const [notes, setNotes] = useState('');
  const [subsHours, setSubsHours] = useState(24);
  const [selectedSubs, setSelectedSubs] = useState([...DEFAULT_SUBJECTS]);
  const [liftedSubsMap, setLiftedSubsMap] = useState({});

  const cargoId = cargo?.id || cargo?.cargoId || cargo?.reference_code || cargo?.reference;

  // Load negotiation data
  const loadData = useCallback(async () => {
    if (!cargoId) return;
    setLoading(true);
    try {
      const res = await fetchNegotiation({ cargoId }, { role: userRole });
      if (res.success) {
        setNegotiation(res.negotiation);
        setRounds(res.rounds || []);

        // Pre-fill form from latest round if available
        if (res.rounds && res.rounds.length > 0) {
          const latest = res.rounds[res.rounds.length - 1];
          setFreightRate(latest.freight_rate != null ? String(latest.freight_rate) : '');
          setFreightBasis(latest.freight_basis || 'PMT');
          setCurrency(latest.currency || 'USD');
          setDemurrageRate(latest.demurrage_rate != null ? String(latest.demurrage_rate) : '');
          setLaytimeTerms(latest.laytime_terms || '');
          setLaycanText(latest.laycan_text || '');
          setSubjectsText(latest.subjects_text || '');
        } else if (cargo) {
          // Pre-populate sensible defaults from cargo
          setFreightRate(cargo.targetRate || cargo.rate || cargo.flete || '');
          setDemurrageRate(cargo.demurrage || cargo.demurrageRate || '5000');
          setLaytimeTerms(cargo.laytime || cargo.terms || '2500 MT / día SSHEX');
          setLaycanText(cargo.laycan || cargo.laycanText || '');
        }
      }
    } catch (err) {
      console.error('[LiveNegotiationDrawer] Error cargando negociación:', err);
    } finally {
      setLoading(false);
    }
  }, [cargoId, cargo, userRole]);

  useEffect(() => {
    if (isOpen) {
      loadData();
    }
  }, [isOpen, loadData]);

  // Live countdown clock ticker (1s)
  useEffect(() => {
    if (!isOpen || !negotiation) return;

    const isClosed = ['CLEAN_FIXED', 'EXPIRED', 'DECLINED', 'WITHDRAWN'].includes(negotiation.status);
    if (isClosed) {
      setTimeRemaining({ diffMs: 0, hours: 0, minutes: 0, seconds: 0, isExpired: negotiation.status === 'EXPIRED' });
      return;
    }

    const targetIso = negotiation.status === 'ON_SUBS' ? negotiation.subs_expires_at : negotiation.expires_at;
    if (!targetIso) return;

    const tick = () => {
      const diff = new Date(targetIso).getTime() - Date.now();
      if (diff <= 0) {
        setTimeRemaining({ diffMs: 0, hours: 0, minutes: 0, seconds: 0, isExpired: true });
      } else {
        const totalSecs = Math.floor(diff / 1000);
        const hours = Math.floor(totalSecs / 3600);
        const minutes = Math.floor((totalSecs % 3600) / 60);
        const seconds = totalSecs % 60;
        setTimeRemaining({ diffMs: diff, hours, minutes, seconds, isExpired: false });
      }
    };

    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [isOpen, negotiation]);

  // Tecla Escape para cerrar drawer
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Handle emitting Firm Offer
  const handleFirmOffer = async (e) => {
    e?.preventDefault();
    if (!freightRate) {
      notifyApp(tPortal('Por favor indique la tarifa de flete.', lang), 'warning');
      return;
    }
    setSubmitting(true);
    try {
      const res = await submitFirmOffer(
        {
          cargoId,
          inquiryId: cargo?.inquiry_id || cargo?.inquiryId || null,
          freightRate: Number(freightRate),
          freightBasis,
          currency,
          demurrageRate: demurrageRate ? Number(demurrageRate) : null,
          laytimeTerms,
          laycanText,
          subjectsText,
          validityMinutes,
          notes,
          actorRole: userRole,
          actorLabel: userRole === 'BROKER' ? 'Mesa Bróker' : userRole === 'OWNER' ? 'Armador' : 'Fletador',
        },
        { role: userRole }
      );
      if (res.success) {
        setNegotiation(res.negotiation);
        setRounds(res.rounds || []);
        setNotes('');
        notifyApp(tPortal('Firm Offer emitida exitosamente.', lang), 'success');
      }
    } catch (err) {
      notifyApp(err.message || tPortal('Error al emitir Firm Offer.', lang), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // Handle emitting Counter Offer
  const handleCounterOffer = async (e) => {
    e?.preventDefault();
    if (!negotiation?.id) return;
    if (!freightRate) {
      notifyApp(tPortal('Por favor indique la tarifa de flete.', lang), 'warning');
      return;
    }
    setSubmitting(true);
    try {
      const res = await submitCounterOffer(
        {
          negotiationId: negotiation.id,
          freightRate: Number(freightRate),
          freightBasis,
          currency,
          demurrageRate: demurrageRate ? Number(demurrageRate) : null,
          laytimeTerms,
          laycanText,
          subjectsText,
          validityMinutes,
          notes,
          actorRole: userRole,
          actorLabel: userRole === 'BROKER' ? 'Mesa Bróker' : userRole === 'OWNER' ? 'Armador' : 'Fletador',
        },
        { role: userRole }
      );
      if (res.success) {
        setNegotiation(res.negotiation);
        setRounds(res.rounds || []);
        setNotes('');
        notifyApp(tPortal('Contraoferta registrada y reloj reiniciado.', lang), 'success');
      }
    } catch (err) {
      notifyApp(err.message || tPortal('Error al enviar contraoferta.', lang), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // Handle Accept on Subs
  const handleAcceptOnSubs = async () => {
    if (!negotiation?.id) return;
    setSubmitting(true);
    try {
      const latest = rounds[rounds.length - 1] || {};
      const res = await acceptOnSubs(
        {
          negotiationId: negotiation.id,
          subsHours,
          subjects: selectedSubs,
          freightRate: latest.freight_rate,
          freightBasis: latest.freight_basis,
          currency: latest.currency,
          demurrageRate: latest.demurrage_rate,
          laytimeTerms: latest.laytime_terms,
          laycanText: latest.laycan_text,
          notes: notes || 'Aceptado condicionalmente bajo subjects (On Subs).',
          actorRole: userRole,
        },
        { role: userRole }
      );
      if (res.success) {
        setNegotiation(res.negotiation);
        setRounds(res.rounds || []);
        setNotes('');
        notifyApp(tPortal('Oferta aceptada On Subs. Reloj de subjects iniciado.', lang), 'success');
      }
    } catch (err) {
      notifyApp(err.message || tPortal('Error al aceptar On Subs.', lang), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // Handle Lift Subs (Clean Fixed)
  const handleLiftSubs = async () => {
    if (!negotiation?.id) return;
    setSubmitting(true);
    try {
      const res = await liftSubjects(
        {
          negotiationId: negotiation.id,
          actorRole: userRole,
          notes: notes || 'Todos los subjects han sido levantados satisfactoriamente. Clean Fixed.',
        },
        { role: userRole }
      );
      if (res.success) {
        setNegotiation(res.negotiation);
        setRounds(res.rounds || []);
        notifyApp(tPortal('¡Enhorabuena! Negociación cerrada en firme (Clean Fixed).', lang), 'success');
      }
    } catch (err) {
      notifyApp(err.message || tPortal('Error al levantar subjects.', lang), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // Handle Decline / Withdraw
  const handleCloseNegotiation = async (actionType) => {
    if (!negotiation?.id) return;
    setSubmitting(true);
    try {
      const res = await closeNegotiation(
        {
          negotiationId: negotiation.id,
          action: actionType,
          notes: notes || (actionType === 'WITHDRAW' ? 'Oferta retirada.' : 'Oferta rechazada.'),
        },
        { role: userRole }
      );
      if (res.success) {
        setNegotiation(res.negotiation);
        setRounds(res.rounds || []);
        notifyApp(tPortal('Negociación finalizada.', lang), 'info');
      }
    } catch (err) {
      notifyApp(err.message || tPortal('Error al cerrar negociación.', lang), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // Semaphore styling
  const semaphoreBadge = useMemo(() => {
    if (!negotiation) {
      return {
        bg: 'bg-slate-100 text-slate-600 border-slate-300',
        label: tPortal('SIN NEGOCIACIÓN', lang),
        timeText: '--:--:--',
      };
    }

    const status = negotiation.status;
    if (status === 'CLEAN_FIXED') {
      return {
        bg: 'bg-emerald-100 text-emerald-800 border-emerald-300',
        label: tPortal('CLEAN FIXED', lang),
        timeText: tPortal('CERRADO EN FIRME', lang),
      };
    }

    if (status === 'EXPIRED' || timeRemaining.isExpired) {
      return {
        bg: 'bg-slate-100 text-slate-500 border-slate-300',
        label: tPortal('EXPIRADA', lang),
        timeText: '00:00:00',
      };
    }

    if (status === 'DECLINED') {
      return {
        bg: 'bg-rose-100 text-rose-700 border-rose-300',
        label: tPortal('RECHAZADA', lang),
        timeText: tPortal('FINALIZADA', lang),
      };
    }

    if (status === 'WITHDRAWN') {
      return {
        bg: 'bg-amber-100 text-amber-700 border-amber-300',
        label: tPortal('RETIRADA', lang),
        timeText: tPortal('RETIRADA', lang),
      };
    }

    const pad = (n) => String(n).padStart(2, '0');
    const timeFormatted = `${pad(timeRemaining.hours)}:${pad(timeRemaining.minutes)}:${pad(timeRemaining.seconds)}`;

    const statusLabel = status === 'ON_SUBS' ? tPortal('ON SUBS', lang) : status === 'COUNTER_OFFER' ? tPortal('CONTRAOFERTA', lang) : tPortal('FIRM OFFER', lang);

    const diffMs = timeRemaining.diffMs;
    if (diffMs > 60 * 60 * 1000) {
      return {
        bg: 'bg-emerald-50 text-emerald-700 border-emerald-300',
        label: statusLabel,
        timeText: timeFormatted,
      };
    } else if (diffMs > 15 * 60 * 1000) {
      return {
        bg: 'bg-amber-50 text-amber-700 border-amber-300',
        label: statusLabel,
        timeText: timeFormatted,
      };
    } else {
      return {
        bg: 'bg-rose-50 text-rose-700 border-rose-300 animate-pulse',
        label: statusLabel,
        timeText: timeFormatted,
      };
    }
  }, [negotiation, timeRemaining, lang, tPortal]);

  const termsRound = useMemo(() => {
    if (!rounds || rounds.length === 0) return null;
    for (let i = rounds.length - 1; i >= 0; i--) {
      if (rounds[i]?.freight_rate != null) {
        return rounds[i];
      }
    }
    return rounds[rounds.length - 1];
  }, [rounds]);

  if (!isOpen) return null;
  if (typeof document === 'undefined') return null;

  const currentStatus = negotiation?.status || 'NONE';
  const isNegotiationActive = ['FIRM_OFFER', 'COUNTER_OFFER'].includes(currentStatus) && !timeRemaining.isExpired;
  const isOnSubs = currentStatus === 'ON_SUBS' && !timeRemaining.isExpired;
  const isCleanFixed = currentStatus === 'CLEAN_FIXED';
  const canMakeFirmOffer = !negotiation || ['EXPIRED', 'DECLINED', 'WITHDRAWN'].includes(currentStatus) || timeRemaining.isExpired;

  const targetDeadlineIso = isOnSubs ? negotiation?.subs_expires_at : negotiation?.expires_at;

  return createPortal(
    <div
      id="live-negotiation-drawer-root"
      onClick={onClose}
      className="fixed inset-0 flex justify-end backdrop-blur-xs transition-opacity animate-fade-in"
      style={{ zIndex: 99999, backgroundColor: 'rgba(15, 23, 42, 0.55)' }}
    >
      <style>{`
        html body #live-negotiation-drawer-root button.lnd-cta-blue,
        html body #live-negotiation-drawer-root .lnd-cta-blue,
        html body.theme-light #live-negotiation-drawer-root button.lnd-cta-blue,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-blue,
        [data-theme="light"] #live-negotiation-drawer-root button.lnd-cta-blue,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-blue {
          background: #eff6ff !important;
          background-color: #eff6ff !important;
          background-image: none !important;
          border: 2px solid #2563eb !important;
          color: #1d4ed8 !important;
        }
        html body #live-negotiation-drawer-root button.lnd-cta-blue:hover,
        html body #live-negotiation-drawer-root .lnd-cta-blue:hover,
        html body.theme-light #live-negotiation-drawer-root button.lnd-cta-blue:hover,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-blue:hover,
        [data-theme="light"] #live-negotiation-drawer-root button.lnd-cta-blue:hover,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-blue:hover {
          background: #dbeafe !important;
          background-color: #dbeafe !important;
          background-image: none !important;
          border: 2px solid #1d4ed8 !important;
          color: #1d4ed8 !important;
        }
        html body #live-negotiation-drawer-root .lnd-cta-blue *,
        html body #live-negotiation-drawer-root .lnd-cta-blue span,
        html body #live-negotiation-drawer-root .lnd-cta-blue i,
        html body #live-negotiation-drawer-root .lnd-cta-blue svg,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-blue *,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-blue span,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-blue i,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-blue svg,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-blue *,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-blue span,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-blue i,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-blue svg {
          color: #1d4ed8 !important;
        }

        html body #live-negotiation-drawer-root button.lnd-cta-amber,
        html body #live-negotiation-drawer-root .lnd-cta-amber,
        html body.theme-light #live-negotiation-drawer-root button.lnd-cta-amber,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-amber,
        [data-theme="light"] #live-negotiation-drawer-root button.lnd-cta-amber,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-amber {
          background: #fffbeb !important;
          background-color: #fffbeb !important;
          background-image: none !important;
          border: 2px solid #d97706 !important;
          color: #b45309 !important;
        }
        html body #live-negotiation-drawer-root button.lnd-cta-amber:hover,
        html body #live-negotiation-drawer-root .lnd-cta-amber:hover,
        html body.theme-light #live-negotiation-drawer-root button.lnd-cta-amber:hover,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-amber:hover,
        [data-theme="light"] #live-negotiation-drawer-root button.lnd-cta-amber:hover,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-amber:hover {
          background: #fef3c7 !important;
          background-color: #fef3c7 !important;
          background-image: none !important;
          border: 2px solid #b45309 !important;
          color: #b45309 !important;
        }
        html body #live-negotiation-drawer-root .lnd-cta-amber *,
        html body #live-negotiation-drawer-root .lnd-cta-amber span,
        html body #live-negotiation-drawer-root .lnd-cta-amber i,
        html body #live-negotiation-drawer-root .lnd-cta-amber svg,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-amber *,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-amber span,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-amber i,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-amber svg,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-amber *,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-amber span,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-amber i,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-amber svg {
          color: #b45309 !important;
        }

        html body #live-negotiation-drawer-root button.lnd-cta-purple,
        html body #live-negotiation-drawer-root .lnd-cta-purple,
        html body.theme-light #live-negotiation-drawer-root button.lnd-cta-purple,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-purple,
        [data-theme="light"] #live-negotiation-drawer-root button.lnd-cta-purple,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-purple {
          background: #faf5ff !important;
          background-color: #faf5ff !important;
          background-image: none !important;
          border: 2px solid #9333ea !important;
          color: #7e22ce !important;
        }
        html body #live-negotiation-drawer-root button.lnd-cta-purple:hover,
        html body #live-negotiation-drawer-root .lnd-cta-purple:hover,
        html body.theme-light #live-negotiation-drawer-root button.lnd-cta-purple:hover,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-purple:hover,
        [data-theme="light"] #live-negotiation-drawer-root button.lnd-cta-purple:hover,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-purple:hover {
          background: #f3e8ff !important;
          background-color: #f3e8ff !important;
          background-image: none !important;
          border: 2px solid #7e22ce !important;
          color: #7e22ce !important;
        }
        html body #live-negotiation-drawer-root .lnd-cta-purple *,
        html body #live-negotiation-drawer-root .lnd-cta-purple span,
        html body #live-negotiation-drawer-root .lnd-cta-purple i,
        html body #live-negotiation-drawer-root .lnd-cta-purple svg,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-purple *,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-purple span,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-purple i,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-purple svg,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-purple *,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-purple span,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-purple i,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-purple svg {
          color: #7e22ce !important;
        }

        html body #live-negotiation-drawer-root button.lnd-cta-emerald,
        html body #live-negotiation-drawer-root .lnd-cta-emerald,
        html body.theme-light #live-negotiation-drawer-root button.lnd-cta-emerald,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-emerald,
        [data-theme="light"] #live-negotiation-drawer-root button.lnd-cta-emerald,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-emerald {
          background: #ecfdf5 !important;
          background-color: #ecfdf5 !important;
          background-image: none !important;
          border: 2px solid #059669 !important;
          color: #047857 !important;
        }
        html body #live-negotiation-drawer-root button.lnd-cta-emerald:hover,
        html body #live-negotiation-drawer-root .lnd-cta-emerald:hover,
        html body.theme-light #live-negotiation-drawer-root button.lnd-cta-emerald:hover,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-emerald:hover,
        [data-theme="light"] #live-negotiation-drawer-root button.lnd-cta-emerald:hover,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-emerald:hover {
          background: #d1fae5 !important;
          background-color: #d1fae5 !important;
          background-image: none !important;
          border: 2px solid #047857 !important;
          color: #047857 !important;
        }
        html body #live-negotiation-drawer-root .lnd-cta-emerald *,
        html body #live-negotiation-drawer-root .lnd-cta-emerald span,
        html body #live-negotiation-drawer-root .lnd-cta-emerald i,
        html body #live-negotiation-drawer-root .lnd-cta-emerald svg,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-emerald *,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-emerald span,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-emerald i,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-emerald svg,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-emerald *,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-emerald span,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-emerald i,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-emerald svg {
          color: #047857 !important;
        }

        html body #live-negotiation-drawer-root button.lnd-cta-rose,
        html body #live-negotiation-drawer-root .lnd-cta-rose,
        html body.theme-light #live-negotiation-drawer-root button.lnd-cta-rose,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-rose,
        [data-theme="light"] #live-negotiation-drawer-root button.lnd-cta-rose,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-rose {
          background: #fff1f2 !important;
          background-color: #fff1f2 !important;
          background-image: none !important;
          border: 2px solid #e11d48 !important;
          color: #be123c !important;
        }
        html body #live-negotiation-drawer-root button.lnd-cta-rose:hover,
        html body #live-negotiation-drawer-root .lnd-cta-rose:hover,
        html body.theme-light #live-negotiation-drawer-root button.lnd-cta-rose:hover,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-rose:hover,
        [data-theme="light"] #live-negotiation-drawer-root button.lnd-cta-rose:hover,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-rose:hover {
          background: #ffe4e6 !important;
          background-color: #ffe4e6 !important;
          background-image: none !important;
          border: 2px solid #be123c !important;
          color: #be123c !important;
        }
        html body #live-negotiation-drawer-root .lnd-cta-rose *,
        html body #live-negotiation-drawer-root .lnd-cta-rose span,
        html body #live-negotiation-drawer-root .lnd-cta-rose i,
        html body #live-negotiation-drawer-root .lnd-cta-rose svg,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-rose *,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-rose span,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-rose i,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-rose svg,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-rose *,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-rose span,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-rose i,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-rose svg {
          color: #be123c !important;
        }

        html body #live-negotiation-drawer-root button.lnd-cta-slate,
        html body #live-negotiation-drawer-root .lnd-cta-slate,
        html body.theme-light #live-negotiation-drawer-root button.lnd-cta-slate,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-slate,
        [data-theme="light"] #live-negotiation-drawer-root button.lnd-cta-slate,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-slate {
          background: #f1f5f9 !important;
          background-color: #f1f5f9 !important;
          background-image: none !important;
          border: 2px solid #334155 !important;
          color: #0f172a !important;
        }
        html body #live-negotiation-drawer-root button.lnd-cta-slate:hover,
        html body #live-negotiation-drawer-root .lnd-cta-slate:hover,
        html body.theme-light #live-negotiation-drawer-root button.lnd-cta-slate:hover,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-slate:hover,
        [data-theme="light"] #live-negotiation-drawer-root button.lnd-cta-slate:hover,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-slate:hover {
          background: #e2e8f0 !important;
          background-color: #e2e8f0 !important;
          background-image: none !important;
          border: 2px solid #0f172a !important;
          color: #0f172a !important;
        }
        html body #live-negotiation-drawer-root .lnd-cta-slate *,
        html body #live-negotiation-drawer-root .lnd-cta-slate span,
        html body #live-negotiation-drawer-root .lnd-cta-slate i,
        html body #live-negotiation-drawer-root .lnd-cta-slate svg,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-slate *,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-slate span,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-slate i,
        html body.theme-light #live-negotiation-drawer-root .lnd-cta-slate svg,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-slate *,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-slate span,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-slate i,
        [data-theme="light"] #live-negotiation-drawer-root .lnd-cta-slate svg {
          color: #0f172a !important;
        }
      `}</style>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-white h-full shadow-2xl flex flex-col border-l border-slate-200 overflow-hidden text-slate-800"
      >
        {/* Top Header with Live Clock */}
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <span className="text-2xl">⏱️</span>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-black text-slate-900">
                  {tPortal('Motor de Negociación Viva', lang)}
                </h2>
                {negotiation?.reference_code && (
                  <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-slate-200 text-slate-700">
                    {negotiation.reference_code}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 font-medium">
                {cargo?.cargoProduct || cargo?.cargoType || tPortal('Carga Activa', lang)} &middot;{' '}
                {Number(cargo?.cargoQtyMt || cargo?.quantity_mt || 0).toLocaleString()} MT
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Clock & Status Semaphore */}
            <div className={`flex flex-col items-end px-3 py-1 rounded-lg border text-right ${semaphoreBadge.bg}`}>
              <span className="text-[10px] font-black uppercase tracking-wider">{semaphoreBadge.label}</span>
              <span className="text-sm font-mono font-black">{semaphoreBadge.timeText}</span>
              {targetDeadlineIso && !isCleanFixed && (
                <span className="text-[9px] opacity-80 font-mono">
                  UTC: {new Date(targetDeadlineIso).toISOString().slice(11, 19)}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs transition cursor-pointer flex items-center gap-1 shadow-2xs shrink-0"
              title={tPortal('Cerrar', lang)}
            >
              <span>✕</span>
              <span>{tPortal('Cerrar', lang)}</span>
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {loading && (
            <div className="flex items-center justify-center py-12 text-slate-400 text-xs font-medium">
              <i className="fa-solid fa-circle-notch fa-spin mr-2"></i> {tPortal('Sincronizando estado...', lang)}
            </div>
          )}

          {/* Clean Fixed Banner */}
          {isCleanFixed && (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 space-y-3 shadow-xs">
              <div className="flex items-center gap-2">
                <span className="text-xl">🤝</span>
                <h3 className="text-sm font-black text-emerald-900 uppercase tracking-wide">
                  {tPortal('Fijación Cerrada en Firme (Clean Fixed)', lang)}
                </h3>
              </div>
              <p className="text-xs text-emerald-800 leading-relaxed">
                {tPortal('Los términos comerciales han sido acordados y todos los subjects han sido levantados. El acuerdo es vinculante.', lang)}
              </p>
              {termsRound && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-emerald-200 text-xs">
                  <div>
                    <span className="block text-[10px] text-emerald-600 font-bold uppercase">{tPortal('Flete Acordado', lang)}</span>
                    <span className="font-black text-emerald-900">
                      ${termsRound.freight_rate} / {termsRound.freight_basis || 'PMT'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-emerald-600 font-bold uppercase">{tPortal('Demurrage', lang)}</span>
                    <span className="font-bold text-emerald-900">${termsRound.demurrage_rate || '0'} / d</span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-emerald-600 font-bold uppercase">{tPortal('Laycan', lang)}</span>
                    <span className="font-bold text-emerald-900">{termsRound.laycan_text || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-emerald-600 font-bold uppercase">{tPortal('Rondas', lang)}</span>
                    <span className="font-bold text-emerald-900">{negotiation.active_round}</span>
                  </div>
                </div>
              )}
              {typeof onFixed === 'function' && (
                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => onFixed(negotiation)}
                    className="lnd-cta-emerald px-4 py-2 rounded-lg text-xs font-black shadow-xs transition cursor-pointer flex items-center gap-1.5"
                  >
                    <span>{tPortal('Ir a Fixture Recap', lang)}</span>
                    <i className="fa-solid fa-arrow-right text-[11px]"></i>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Audit Trail - Rounds Timeline */}
          <div className="space-y-3">
            <h3 className="text-xs font-black uppercase text-slate-500 tracking-wider flex items-center gap-1.5">
              <span>📜</span>
              <span>{tPortal('Línea de Tiempo de Rondas (Audit Trail)', lang)}</span>
              <span className="text-[10px] font-normal text-slate-400">({rounds.length})</span>
            </h3>

            {rounds.length === 0 ? (
              <div className="p-4 rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-400">
                {tPortal('Aún no hay ofertas registradas para este embarque.', lang)}
              </div>
            ) : (
              <div className="space-y-2.5">
                {rounds.map((rnd, idx) => {
                  const prevRnd = idx > 0 ? rounds[idx - 1] : null;
                  const deltaFreight =
                    prevRnd && rnd.freight_rate != null && prevRnd.freight_rate != null
                      ? Number(rnd.freight_rate) - Number(prevRnd.freight_rate)
                      : null;

                  return (
                    <div
                      key={rnd.id || idx}
                      className="p-3.5 rounded-xl border border-slate-200 bg-white shadow-2xs text-xs space-y-2 transition hover:border-slate-300"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded font-black text-[10px] bg-slate-100 text-slate-700">
                            Ronda #{rnd.round_number}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                              rnd.action_type === 'FIRM_OFFER'
                                ? 'bg-blue-100 text-blue-800'
                                : rnd.action_type === 'COUNTER_OFFER'
                                ? 'bg-amber-100 text-amber-800'
                                : rnd.action_type === 'ON_SUBS'
                                ? 'bg-purple-100 text-purple-800'
                                : rnd.action_type === 'LIFT_SUBS'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {rnd.action_type}
                          </span>
                          <span className="text-slate-500 font-semibold">{rnd.actor_label || rnd.actor_role}</span>
                        </div>
                        <span className="text-[10px] text-slate-400 font-mono">
                          {new Date(rnd.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>

                      {/* Terms Delta Comparison */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1.5 border-t border-slate-100 text-[11px]">
                        <div>
                          <span className="text-slate-400 block text-[9px] uppercase font-bold">{tPortal('Flete', lang)}</span>
                          <span className="font-black text-slate-800">
                            ${rnd.freight_rate ?? '--'} / {rnd.freight_basis}
                          </span>
                          {deltaFreight !== null && deltaFreight !== 0 && (
                            <span
                              className={`ml-1 font-mono text-[10px] font-bold ${
                                deltaFreight > 0 ? 'text-emerald-600' : 'text-rose-600'
                              }`}
                            >
                              {deltaFreight > 0 ? `+${deltaFreight}` : deltaFreight}
                            </span>
                          )}
                        </div>

                        <div>
                          <span className="text-slate-400 block text-[9px] uppercase font-bold">{tPortal('Demurrage', lang)}</span>
                          <span className="font-semibold text-slate-700">
                            {rnd.demurrage_rate ? `$${rnd.demurrage_rate}/d` : '--'}
                          </span>
                        </div>

                        <div>
                          <span className="text-slate-400 block text-[9px] uppercase font-bold">{tPortal('Laycan', lang)}</span>
                          <span className="font-medium text-slate-700">{rnd.laycan_text || '--'}</span>
                        </div>

                        <div>
                          <span className="text-slate-400 block text-[9px] uppercase font-bold">{tPortal('Validez', lang)}</span>
                          <span className="font-medium text-slate-700">
                            {rnd.validity_minutes ? `${rnd.validity_minutes} min` : '--'}
                          </span>
                        </div>
                      </div>

                      {rnd.notes && (
                        <div className="text-[11px] text-slate-600 bg-slate-50 p-2 rounded border border-slate-100">
                          <span className="font-bold text-slate-500 mr-1">{tPortal('Notas', lang)}:</span>
                          {rnd.notes}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Contextual Action Section */}
          <div className="border-t border-slate-200 pt-5 space-y-4">
            {/* Mode 1: Emit Firm Offer */}
            {canMakeFirmOffer && (
              <form onSubmit={handleFirmOffer} className="p-4 rounded-xl border border-blue-200 bg-blue-50/50 space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black uppercase text-blue-900 flex items-center gap-1.5">
                    <span>🚀</span>
                    <span>{tPortal('Emitir Firm Offer con Reloj', lang)}</span>
                  </h4>
                  <span className="text-[10px] text-blue-700 font-bold bg-blue-100 px-2 py-0.5 rounded">
                    {tPortal('Turno Activo: Emisor', lang)}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">
                      {tPortal('Tarifa Flete ($)', lang)} *
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="number"
                        step="0.01"
                        required
                        value={freightRate}
                        onChange={(e) => setFreightRate(e.target.value)}
                        placeholder="32.50"
                        className="w-full h-8 px-2 border border-slate-300 rounded bg-white text-xs font-bold text-slate-800"
                      />
                      <select
                        value={freightBasis}
                        onChange={(e) => setFreightBasis(e.target.value)}
                        className="w-24 shrink-0 h-8 px-2 border border-slate-300 rounded bg-white text-[11px] font-bold text-slate-700"
                      >
                        <option value="PMT">$/MT</option>
                        <option value="LUMPSUM">Lumpsum</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">
                      {tPortal('Demurrage ($ / día)', lang)}
                    </label>
                    <input
                      type="number"
                      value={demurrageRate}
                      onChange={(e) => setDemurrageRate(e.target.value)}
                      placeholder="5000"
                      className="w-full h-8 px-2 border border-slate-300 rounded bg-white text-xs text-slate-800"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">
                      {tPortal('Laytime / Ritmo', lang)}
                    </label>
                    <input
                      type="text"
                      value={laytimeTerms}
                      onChange={(e) => setLaytimeTerms(e.target.value)}
                      placeholder="2,500 MT/d SSHEX"
                      className="w-full h-8 px-2 border border-slate-300 rounded bg-white text-xs text-slate-800"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">
                      {tPortal('Ventana Laycan', lang)}
                    </label>
                    <input
                      type="text"
                      value={laycanText}
                      onChange={(e) => setLaycanText(e.target.value)}
                      placeholder="10-15 Ene 2027"
                      className="w-full h-8 px-2 border border-slate-300 rounded bg-white text-xs text-slate-800"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">
                      {tPortal('Validez de Oferta', lang)}
                    </label>
                    <div className="flex gap-1.5">
                      {VALIDITY_PRESETS.map((p) => (
                        <button
                          key={p.minutes}
                          type="button"
                          onClick={() => setValidityMinutes(p.minutes)}
                          className={`flex-1 h-8 rounded text-[11px] font-black border transition cursor-pointer ${
                            validityMinutes === p.minutes
                              ? 'lnd-cta-blue shadow-2xs'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">
                    {tPortal('Notas / Cláusulas Clave', lang)}
                  </label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={tPortal('Términos especiales, comisiones, calado máximo...', lang)}
                    className="w-full p-2 border border-slate-300 rounded bg-white text-xs text-slate-800"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="lnd-cta-blue px-5 py-2 font-black text-xs rounded-lg shadow-xs transition cursor-pointer flex items-center gap-2 disabled:opacity-60"
                  >
                    <span>
                      {submitting ? tPortal('Emitiendo...', lang) : tPortal('Emitir Firm Offer', lang)}
                    </span>
                    <i className="fa-solid fa-paper-plane text-[11px]"></i>
                  </button>
                </div>
              </form>
            )}

            {/* Mode 2: In Ongoing Firm / Counter Offer */}
            {isNegotiationActive && (
              <div className="space-y-4">
                {/* Action Sub-tabs */}
                <div className="flex border-b border-slate-200">
                  <button
                    type="button"
                    onClick={() => setActiveTab('counter')}
                    className={`px-4 py-2 text-xs font-bold border-b-2 transition cursor-pointer ${
                      activeTab === 'counter'
                        ? 'border-amber-600 text-amber-700'
                        : 'border-transparent text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {tPortal('Enviar Contraoferta', lang)}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('on_subs')}
                    className={`px-4 py-2 text-xs font-bold border-b-2 transition cursor-pointer ${
                      activeTab === 'on_subs'
                        ? 'border-purple-600 text-purple-700'
                        : 'border-transparent text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {tPortal('Aceptar → On Subs', lang)}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('close')}
                    className={`px-4 py-2 text-xs font-bold border-b-2 transition cursor-pointer ${
                      activeTab === 'close'
                        ? 'border-rose-600 text-rose-700'
                        : 'border-transparent text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {tPortal('Rechazar / Retirar', lang)}
                  </button>
                </div>

                {activeTab === 'counter' && (
                  <form onSubmit={handleCounterOffer} className="p-4 rounded-xl border border-amber-200 bg-amber-50/50 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">
                          {tPortal('Nuevo Flete ($)', lang)} *
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            type="number"
                            step="0.01"
                            required
                            value={freightRate}
                            onChange={(e) => setFreightRate(e.target.value)}
                            className="w-full h-8 px-2 border border-slate-300 rounded bg-white text-xs font-bold text-slate-800"
                          />
                          <select
                            value={freightBasis}
                            onChange={(e) => setFreightBasis(e.target.value)}
                            className="w-24 shrink-0 h-8 px-2 border border-slate-300 rounded bg-white text-[11px] font-bold text-slate-700"
                          >
                            <option value="PMT">$/MT</option>
                            <option value="LUMPSUM">Lumpsum</option>
                          </select>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">
                          {tPortal('Demurrage ($/d)', lang)}
                        </label>
                        <input
                          type="number"
                          value={demurrageRate}
                          onChange={(e) => setDemurrageRate(e.target.value)}
                          className="w-full h-8 px-2 border border-slate-300 rounded bg-white text-xs text-slate-800"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">
                          {tPortal('Nuevo Reloj de Validez', lang)}
                        </label>
                        <div className="flex gap-1">
                          {VALIDITY_PRESETS.slice(0, 4).map((p) => (
                            <button
                              key={p.minutes}
                              type="button"
                              onClick={() => setValidityMinutes(p.minutes)}
                              className={`flex-1 h-8 rounded text-[10px] font-black border transition cursor-pointer ${
                                validityMinutes === p.minutes
                                  ? 'lnd-cta-amber shadow-2xs'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                              }`}
                            >
                              {p.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">
                        {tPortal('Justificación / Modificaciones', lang)}
                      </label>
                      <textarea
                        rows={2}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder={tPortal('Explique los términos contraofertados...', lang)}
                        className="w-full p-2 border border-slate-300 rounded bg-white text-xs text-slate-800"
                      />
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={submitting}
                        className="lnd-cta-amber px-4 py-2 font-black text-xs rounded-lg shadow-xs transition cursor-pointer disabled:opacity-60"
                      >
                        <span>
                          {submitting ? tPortal('Enviando...', lang) : tPortal('Disparar Contraoferta', lang)}
                        </span>
                      </button>
                    </div>
                  </form>
                )}

                {activeTab === 'on_subs' && (
                  <div className="p-4 rounded-xl border border-purple-200 bg-purple-50/50 space-y-3">
                    <h4 className="text-xs font-black uppercase text-purple-900">
                      {tPortal('Aceptar Términos Sujeto a Subjects (On Subs)', lang)}
                    </h4>
                    <p className="text-xs text-purple-800">
                      {tPortal('Al aceptar On Subs se bloquea el flete y se otorga una ventana para verificar subjects.', lang)}
                    </p>

                    <div className="space-y-1.5">
                      <label className="block text-[10px] font-bold text-slate-700 uppercase">
                        {tPortal('Checklist de Subjects Obligatorios', lang)}:
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        {DEFAULT_SUBJECTS.map((sub) => (
                          <label key={sub} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={selectedSubs.includes(sub)}
                              onChange={(e) => {
                                if (e.target.checked) setSelectedSubs([...selectedSubs, sub]);
                                else setSelectedSubs(selectedSubs.filter((s) => s !== sub));
                              }}
                              className="rounded border-slate-300 text-purple-600 focus:ring-purple-500"
                            />
                            <span>{sub}</span>
                          </label>
                        ))}
                      </div>
                    </div>

                    <div className="pt-2 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-slate-600 font-bold">{tPortal('Plazo de Subjects', lang)}:</span>
                        <button
                          type="button"
                          onClick={() => setSubsHours(24)}
                          className={`px-3 py-1 rounded text-xs font-bold border transition cursor-pointer ${
                            subsHours === 24
                              ? 'lnd-cta-purple'
                              : 'bg-white text-slate-700 border-slate-300'
                          }`}
                        >
                          24 Horas
                        </button>
                        <button
                          type="button"
                          onClick={() => setSubsHours(48)}
                          className={`px-3 py-1 rounded text-xs font-bold border transition cursor-pointer ${
                            subsHours === 48
                              ? 'lnd-cta-purple'
                              : 'bg-white text-slate-700 border-slate-300'
                          }`}
                        >
                          48 Horas
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={handleAcceptOnSubs}
                        disabled={submitting}
                        className="lnd-cta-purple px-4 py-2 font-black text-xs rounded-lg shadow-xs transition cursor-pointer disabled:opacity-60"
                      >
                        <span>
                          {submitting ? tPortal('Procesando...', lang) : tPortal('Confirmar y Pasar a On Subs', lang)}
                        </span>
                      </button>
                    </div>
                  </div>
                )}

                {activeTab === 'close' && (
                  <div className="p-4 rounded-xl border border-rose-200 bg-rose-50/50 space-y-3">
                    <h4 className="text-xs font-black uppercase text-rose-900">
                      {tPortal('Declinar o Retirar Oferta', lang)}
                    </h4>
                    <p className="text-xs text-rose-800">
                      {tPortal('Esta acción cierra la ronda activa y detiene el reloj.', lang)}
                    </p>
                    <textarea
                      rows={2}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder={tPortal('Motivo del rechazo o retiro...', lang)}
                      className="w-full p-2 border border-slate-300 rounded bg-white text-xs text-slate-800"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => handleCloseNegotiation('WITHDRAW')}
                        disabled={submitting}
                        className="lnd-cta-slate px-3 py-1.5 text-xs font-bold rounded cursor-pointer disabled:opacity-60"
                      >
                        <span>{tPortal('Retirar Oferta', lang)}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCloseNegotiation('DECLINE')}
                        disabled={submitting}
                        className="lnd-cta-rose px-3 py-1.5 text-xs font-bold rounded cursor-pointer disabled:opacity-60"
                      >
                        <span>{tPortal('Rechazar Oferta', lang)}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Mode 3: In On Subs */}
            {isOnSubs && (
              <div className="p-4 rounded-xl border border-purple-200 bg-purple-50/50 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-black uppercase text-purple-900 flex items-center gap-1.5">
                      <span>⏳</span>
                      <span>{tPortal('Estado On Subs — Verificación de Condiciones', lang)}</span>
                    </h4>
                    <p className="text-xs text-purple-800">
                      {tPortal('Marque los subjects verificados antes de cerrar en firme.', lang)}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-purple-700 uppercase font-bold block">{tPortal('Límite Subjects', lang)}</span>
                    <span className="text-sm font-mono font-black text-purple-900">
                      {semaphoreBadge.timeText}
                    </span>
                  </div>
                </div>

                <div className="space-y-2 bg-white p-3 rounded-lg border border-purple-200">
                  <span className="text-[10px] font-bold text-slate-500 uppercase block">
                    {tPortal('Checklist de Levantamiento', lang)}:
                  </span>
                  {(Array.isArray(negotiation?.subjects_json) ? negotiation.subjects_json : DEFAULT_SUBJECTS).map((sub) => {
                    const isChecked = Boolean(liftedSubsMap[sub]);
                    return (
                      <label key={sub} className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) =>
                            setLiftedSubsMap({ ...liftedSubsMap, [sub]: e.target.checked })
                          }
                          className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                        />
                        <span className={isChecked ? 'line-through text-slate-400' : 'font-medium'}>{sub}</span>
                      </label>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    onClick={() => handleCloseNegotiation('DECLINE')}
                    disabled={submitting}
                    className="px-3 py-1.5 border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-bold rounded cursor-pointer disabled:opacity-60"
                  >
                    {tPortal('Declarar Fallido (Subjects No Levantados)', lang)}
                  </button>

                  <button
                    type="button"
                    onClick={handleLiftSubs}
                    disabled={submitting}
                    className="lnd-cta-emerald px-5 py-2 font-black text-xs rounded-lg shadow-xs transition cursor-pointer flex items-center gap-2 disabled:opacity-60"
                  >
                    <span>
                      {submitting ? tPortal('Levantando...', lang) : tPortal('Levantar Subjects (Clean Fixed)', lang)}
                    </span>
                    <i className="fa-solid fa-check-double text-[11px]"></i>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
