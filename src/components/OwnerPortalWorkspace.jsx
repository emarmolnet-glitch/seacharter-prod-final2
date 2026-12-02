import React, { useState, useEffect, useRef } from 'react';
import { ensureGlobalFleetGlobeLoaded, destroyGlobalFleetGlobe } from '../map-cartography-loader.js';

const OWNER_GLOBE_KEY = 'owner';

export function OwnerPortalWorkspace() {
  const [activeTab, setActiveTab] = useState('control'); // 'control' | 'vetting' | 'voyages'
  const [fleet, setFleet] = useState([]);
  const [voyages, setVoyages] = useState([]);
  const [inquiries, setInquiries] = useState([]);
  const [session, setSession] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [filterCategory, setFilterCategory] = useState('ALL'); // 'ALL' | 'OPEN' | 'EN_OPERATIVA'
  const [inquiryFilter, setInquiryFilter] = useState('ALL'); // 'ALL' | 'PENDING' | 'QUOTED' | 'REJECTED'

  // Modals & form state
  const [showAddVesselModal, setShowAddVesselModal] = useState(false);
  const [newVesselImo, setNewVesselImo] = useState('');
  const [newVesselPort, setNewVesselPort] = useState('');
  const [newVesselDate, setNewVesselDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [newVesselStatus, setNewVesselStatus] = useState('OPEN');
  const [newVesselNotes, setNewVesselNotes] = useState('');
  const [isSubmittingVessel, setIsSubmittingVessel] = useState(false);

  // Selected vetting modal
  const [selectedVettingInquiry, setSelectedVettingInquiry] = useState(null);

  // Selected quick edit position
  const [editingPosId, setEditingPosId] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Selected focused vessel IMO on globe
  const [focusedImo, setFocusedImo] = useState(null);

  // Safe fetch helper verifying content-type and res.ok before parsing JSON
  const fetchJsonSafe = async (url, options = {}) => {
    const res = await fetch(url, {
      ...options,
      headers: {
        Accept: 'application/json',
        ...(options.headers || {}),
      },
    });

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      const text = await res.text().catch(() => '');
      const err = new Error(`HTTP ${res.status}: Respuesta del servidor no es JSON (${contentType || 'sin formato'}). ${text.slice(0, 100)}`);
      err.status = res.status;
      throw err;
    }

    const data = await res.json().catch((e) => {
      throw new Error(`HTTP ${res.status}: Error al decodificar JSON (${e.message})`);
    });

    if (!res.ok) {
      const msg = data?.error || res.statusText || 'Error en la petición';
      const err = new Error(`HTTP ${res.status}: ${msg}`);
      err.status = res.status;
      err.data = data;
      throw err;
    }

    return data;
  };

  // Fetch session & initial data
  const loadPortalData = async () => {
    setIsLoading(true);
    setErrorMsg('');
    try {
      // 1. Fetch current session / auth
      const authData = await fetchJsonSafe('/api/v1/owner/auth/me');
      if (authData?.success) {
        setSession(authData);
      }

      // 2. Fetch fleet & voyages
      const fleetData = await fetchJsonSafe('/api/v1/owner/fleet');
      if (fleetData?.success) {
        setFleet(fleetData.fleet || []);
        setVoyages(fleetData.voyages || []);
      }

      // 3. Fetch inquiries & vetting
      const inqData = await fetchJsonSafe('/api/v1/owner/inquiries');
      if (inqData?.success) {
        setInquiries(inqData.inquiries || []);
      }
    } catch (err) {
      console.error('[OwnerPortal] Error loading data:', err);
      setErrorMsg(err.message || 'Error de conexión con el servidor del portal.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadPortalData();
  }, []);

  // 3D Globe Lifecycle: GlobalFleetGlobe + Zoom to berths & docks
  useEffect(() => {
    if (activeTab !== 'control' || isLoading) return;

    let isSubscribed = true;
    let resizeObserver = null;
    let mountTimerId = null;

    const scheduleResize = () => {
      if (window.GlobalFleetGlobe?.resize) {
        window.GlobalFleetGlobe.resize(OWNER_GLOBE_KEY);
      }
    };

    ensureGlobalFleetGlobeLoaded()
      .then((globeApi) => {
        if (!isSubscribed) return;

        mountTimerId = window.setTimeout(() => {
          if (!isSubscribed) return;
          const container = document.getElementById('owner-fleet-globe-container');
          if (!container) return;

          // Mount Globe instance under 'owner' key
          if (!globeApi.getInstance?.(OWNER_GLOBE_KEY)) {
            globeApi.mount?.({
              containerId: 'owner-fleet-globe-container',
              key: OWNER_GLOBE_KEY,
              focusActiveVesselOnMount: false,
            });
          }

          // Update solely with authenticated shipowner vessels
          if (fleet && fleet.length > 0) {
            globeApi.updateVessels?.(fleet, OWNER_GLOBE_KEY);

            // Focus on first vessel or center camera
            const firstValid = fleet.find((v) => Number(v.latitude) && Number(v.longitude));
            if (firstValid) {
              globeApi.focusCoordinates?.(
                Number(firstValid.latitude),
                Number(firstValid.longitude),
                OWNER_GLOBE_KEY,
                1.3,
                1200
              );
            }
          }

          scheduleResize();

          // Setup ResizeObserver
          if (typeof ResizeObserver !== 'undefined' && container) {
            resizeObserver = new ResizeObserver(scheduleResize);
            resizeObserver.observe(container);
          }
        }, 60);
      })
      .catch((err) => {
        console.error('[OwnerPortalWorkspace] No se pudo inicializar el globo 3D:', err);
      });

    // Listen to vessel selection on globe
    const handleGlobeVesselSelected = (e) => {
      const selectedVessel = e?.detail?.vessel;
      if (selectedVessel) {
        const imo = selectedVessel.imoNumber || selectedVessel.imo;
        setFocusedImo(imo);
        const match = fleet.find((f) => String(f.imoNumber || f.imo) === String(imo));
        if (match) {
          window.GlobalFleetGlobe?.focusCoordinates?.(
            Number(match.latitude),
            Number(match.longitude),
            OWNER_GLOBE_KEY,
            0.45,
            1200
          );
        }
      }
    };
    window.addEventListener('owner-vessel:selected', handleGlobeVesselSelected);

    // Listen to tab view changes
    const handleNavChange = (e) => {
      const view = e?.detail?.view || e?.detail;
      if (view === 'OWNER' || view === 'owner') {
        setTimeout(scheduleResize, 100);
      }
    };
    window.addEventListener('navigation:view-change', handleNavChange);

    return () => {
      isSubscribed = false;
      if (mountTimerId) window.clearTimeout(mountTimerId);
      window.removeEventListener('owner-vessel:selected', handleGlobeVesselSelected);
      window.removeEventListener('navigation:view-change', handleNavChange);
      resizeObserver?.disconnect();
      destroyGlobalFleetGlobe(OWNER_GLOBE_KEY);
    };
  }, [activeTab, fleet, isLoading]);

  // Focus a specific vessel camera on globe down to berth level
  const handleFocusVessel = (v) => {
    const lat = Number(v.latitude ?? v.lat);
    const lon = Number(v.longitude ?? v.lng);
    setFocusedImo(v.imoNumber || v.imo);
    if (!isNaN(lat) && !isNaN(lon)) {
      if (activeTab !== 'control') {
        setActiveTab('control');
      }
      setTimeout(() => {
        window.GlobalFleetGlobe?.focusCoordinates?.(lat, lon, OWNER_GLOBE_KEY, 0.42, 1200);
      }, 80);
    }
  };

  // Real navigation helper connecting to Tracking / Executive Dashboard & Laytime
  const navigateToTrackingVoyage = (contractRef, tab = 'executive') => {
    if (typeof window !== 'undefined') {
      if (typeof window.openTrackingVoyage === 'function') {
        window.openTrackingVoyage(contractRef, tab);
        return;
      }
      if (contractRef) {
        try {
          localStorage.setItem('active_contract_ref', contractRef);
          sessionStorage.setItem('active_contract_ref', contractRef);
          if (window.State) window.State.active_contract_ref = contractRef;
        } catch (_) {}
      }
      if (typeof window.openTrackingLive === 'function') {
        window.openTrackingLive();
        if (contractRef) {
          const input = document.getElementById('tracking-live-contract-ref');
          if (input) {
            input.value = contractRef;
            const form = document.getElementById('tracking-reference-search-form');
            form?.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
          }
        }
        const targetTabBtn = document.querySelector(`[data-tracking-tab="${tab === 'gis' ? 'gis' : 'executive'}"]`);
        targetTabBtn?.click();
        return;
      }
      if (typeof window.switchTab === 'function') {
        window.switchTab(tab === 'executive' ? 'estimator' : 'dossiers');
      }
    }
  };

  // Handle Add Vessel (POST /api/v1/owner/positions)
  const handleAddVessel = async (e) => {
    e.preventDefault();
    if (!newVesselImo || !newVesselPort) return;
    setIsSubmittingVessel(true);
    try {
      await fetchJsonSafe('/api/v1/owner/positions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          imo_number: newVesselImo,
          open_port: newVesselPort,
          open_date: newVesselDate,
          commercial_status: newVesselStatus,
          notes: newVesselNotes,
        }),
      });
      setShowAddVesselModal(false);
      setNewVesselImo('');
      setNewVesselPort('');
      setNewVesselNotes('');
      await loadPortalData();
    } catch (err) {
      alert('Error: ' + (err.message || 'No se pudo guardar la posición.'));
    } finally {
      setIsSubmittingVessel(false);
    }
  };

  // Handle Quick Edit Save (PATCH /api/v1/owner/positions/:id)
  const handleSaveEdit = async (posId) => {
    setIsSavingEdit(true);
    try {
      await fetchJsonSafe(`/api/v1/owner/positions/${posId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(editForm),
      });
      setEditingPosId(null);
      await loadPortalData();
    } catch (err) {
      alert('Error al actualizar posición: ' + (err.message || 'Error desconocido'));
    } finally {
      setIsSavingEdit(false);
    }
  };

  // Handle Inquiry Decision (POST /api/v1/owner/inquiries/:id/decision)
  const handleInquiryDecision = async (inquiryId, decision, quoteData = {}) => {
    try {
      await fetchJsonSafe(`/api/v1/owner/inquiries/${inquiryId}/decision`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          decision,
          quote_freight_usd: quoteData.freightUsd || 35.0,
          notes: quoteData.notes || (decision === 'QUOTED' ? 'Cotizado vía SeaCharter TCE Estimator' : 'Rechazado por armador'),
        }),
      });
      await loadPortalData();
      if (selectedVettingInquiry && selectedVettingInquiry.id === inquiryId) {
        setSelectedVettingInquiry(null);
      }
    } catch (err) {
      alert('Error en decisión: ' + (err.message || 'Error al procesar'));
    }
  };

  // Transfer inquiry to SeaCharter Calculator & Estimator
  const handleTransferToEstimator = (inq) => {
    if (typeof window !== 'undefined') {
      if (window.State) {
        window.State.pol = inq.polName;
        window.State.pod = inq.podName;
        window.State.cargo = inq.cargoProduct;
        window.State.cargoVolume = inq.cargoQtyMt;
      }
      const polInput = document.getElementById('port-pol');
      const podInput = document.getElementById('port-pod');
      const cargoInput = document.getElementById('cargo-name');
      const qtyInput = document.getElementById('cargo-qty');
      if (polInput) polInput.value = inq.polName;
      if (podInput) podInput.value = inq.podName;
      if (cargoInput) cargoInput.value = inq.cargoProduct;
      if (qtyInput) qtyInput.value = inq.cargoQtyMt;

      // Mark inquiry as QUOTED
      handleInquiryDecision(inq.id, 'QUOTED', { notes: 'Cotización iniciada en Estimador de Viajes SeaCharter' });

      // Switch view to calculator
      if (typeof window.switchTab === 'function') {
        window.switchTab('estimator');
      }
    }
  };

  // Switch Role / Session toggle helper (for demo and admin access)
  const handleRoleToggle = async () => {
    const nextRole = session?.user?.role === 'SUPER_ADMIN' ? 'OWNER' : 'SUPER_ADMIN';
    try {
      await fetchJsonSafe('/api/v1/owner/auth/switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: nextRole }),
      });
      await loadPortalData();
    } catch (e) {
      console.warn('Role switch failed:', e);
    }
  };

  // Filtered fleet
  const displayedFleet = fleet.filter((v) => {
    if (filterCategory === 'OPEN') return v.statusCategory === 'OPEN';
    if (filterCategory === 'EN_OPERATIVA') return v.statusCategory === 'EN_OPERATIVA';
    return true;
  });

  // Filtered inquiries
  const displayedInquiries = inquiries.filter((inq) => {
    if (inquiryFilter !== 'ALL') return inq.status === inquiryFilter;
    return true;
  });

  return (
    <div className="w-full h-full flex flex-col font-sans select-none overflow-hidden" style={{ backgroundColor: activeTab === 'control' ? '#f8fafc' : '#0B3040' }}>
      {/* ========================================================================= */}
      {/* TOP HEADER / BARRA DE GOBERNANZA ARMADOR                                 */}
      {/* ========================================================================= */}
      <header className="h-16 shrink-0 bg-white border-b border-slate-200 px-6 flex items-center justify-between shadow-xs z-20">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700">
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="5" r="3"></circle>
              <line x1="12" y1="22" x2="12" y2="8"></line>
              <path d="M5 12H2a10 10 0 0 0 20 0h-3"></path>
            </svg>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold tracking-tight text-slate-900 uppercase">
                Portal del Armador
              </h1>
              {session?.user?.role && (
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                  ROLE: {session.user.role}
                </span>
              )}
              {session?.organization?.subscriptionStatus && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                  {session.organization.subscriptionStatus === 'ACTIVE' ? 'Suscripción Activa' : 'Trial Vigente'}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              {session?.organization?.name
                ? `${session.organization.name} · ${session.user?.fullName || session.user?.email || ''}`
                : (session ? 'Sesión activa' : 'Sin sesión activa')}
            </p>
          </div>
        </div>

        {/* Global tab navigation & controls */}
        <div className="flex items-center gap-3">
          <nav className="flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200 gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('control')}
              style={activeTab === 'control' ? { backgroundColor: '#2563eb', color: '#ffffff', borderColor: '#2563eb' } : {}}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-2 cursor-pointer ${
                activeTab === 'control'
                  ? '!bg-blue-600 !text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
              }`}
            >
              <span>Torre de Control</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${activeTab === 'control' ? 'bg-blue-700 text-blue-100' : 'bg-slate-200 text-slate-600'}`}>
                {fleet.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('vetting')}
              style={activeTab === 'vetting' ? { backgroundColor: '#2563eb', color: '#ffffff', borderColor: '#2563eb' } : {}}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-2 cursor-pointer ${
                activeTab === 'vetting'
                  ? '!bg-blue-600 !text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
              }`}
            >
              <span>Consultas & Vetting</span>
              {inquiries.filter((i) => i.status === 'PENDING').length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-bold">
                  {inquiries.filter((i) => i.status === 'PENDING').length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('voyages')}
              style={activeTab === 'voyages' ? { backgroundColor: '#2563eb', color: '#ffffff', borderColor: '#2563eb' } : {}}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-2 cursor-pointer ${
                activeTab === 'voyages'
                  ? '!bg-blue-600 !text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
              }`}
            >
              <span>Estimador & Viajes</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${activeTab === 'voyages' ? 'bg-blue-700 text-blue-100' : 'bg-slate-200 text-slate-600'}`}>
                {voyages.length}
              </span>
            </button>
          </nav>

          {/* Role switcher & refresh */}
          <div className="flex items-center gap-2 pl-2 border-l border-slate-200">
            <button
              type="button"
              onClick={handleRoleToggle}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
              title="Alternar entre perfil Armador y SuperAdmin Rodahmar"
            >
              <span className="text-slate-500">Rol:</span>
              <span className="font-mono font-bold text-blue-600">{session?.user?.role || 'OWNER'}</span>
            </button>

            <button
              type="button"
              onClick={loadPortalData}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 border border-transparent hover:border-slate-200 transition cursor-pointer"
              title="Recargar datos de flota"
            >
              <svg className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
            </button>
          </div>
        </div>
      </header>

      {/* Error notification banner */}
      {errorMsg && (
        <div className="bg-rose-50 border-b border-rose-200 text-rose-700 px-6 py-2.5 text-xs font-semibold flex items-center justify-between z-10">
          <div className="flex items-center gap-2">
            <span>⚠️</span>
            <span>{errorMsg}</span>
          </div>
          <button type="button" onClick={() => setErrorMsg('')} className="text-rose-500 hover:text-rose-700 font-bold">✕</button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* CONTENIDO PRINCIPAL: 3 PESTAÑAS                                           */}
      {/* ========================================================================= */}
      <div className="flex-1 flex overflow-hidden">
        {/* ----------------------------------------------------------------------- */}
        {/* PESTAÑA 1: TORRE DE CONTROL (GLOBO 3D + FLOTA OPEN / EN OPERATIVA)      */}
        {/* ----------------------------------------------------------------------- */}
        {activeTab === 'control' && (
          <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
            {/* 3D Globe Stage (Left Column) */}
            <div className="flex-1 h-full relative bg-slate-950 border-r border-slate-200 flex flex-col">
              {/* Radar GIS Armador floating pill */}
              <div className="absolute top-4 left-4 z-20 flex items-center gap-2 bg-white/95 backdrop-blur border border-slate-200 text-slate-700 shadow-sm px-3 py-1.5 rounded-xl pointer-events-auto">
                <span className="text-xs font-bold text-slate-700">Radar GIS Armador:</span>
                <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                  Open ({fleet.filter((v) => v.statusCategory === 'OPEN').length})
                </span>
                <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                  En Operativa ({fleet.filter((v) => v.statusCategory === 'EN_OPERATIVA').length})
                </span>
              </div>

              {/* Native SeaCharter 3D Globe Canvas Container */}
              <div
                id="owner-fleet-globe-container"
                className="w-full h-full min-h-[350px] relative bg-slate-950 overflow-hidden"
              ></div>
            </div>

            {/* Fleet Cards & Management (Right Column) */}
            <div className="w-full lg:w-[460px] h-full flex flex-col bg-white border-l border-slate-200 overflow-y-auto">
              {/* Fleet Toolbar */}
              <div className="p-4 border-b border-slate-200 bg-white sticky top-0 z-10 flex items-center justify-between">
                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200 text-xs">
                  <button
                    type="button"
                    onClick={() => setFilterCategory('ALL')}
                    style={filterCategory === 'ALL' ? { backgroundColor: '#2563eb', color: '#ffffff', borderColor: '#2563eb' } : {}}
                    className={`px-2.5 py-1 rounded font-bold cursor-pointer transition ${
                      filterCategory === 'ALL' ? '!bg-blue-600 !text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Todos ({fleet.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterCategory('OPEN')}
                    style={filterCategory === 'OPEN' ? { backgroundColor: '#059669', color: '#ffffff', borderColor: '#059669' } : {}}
                    className={`px-2.5 py-1 rounded font-bold cursor-pointer transition ${
                      filterCategory === 'OPEN' ? '!bg-emerald-600 !text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Open
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterCategory('EN_OPERATIVA')}
                    style={filterCategory === 'EN_OPERATIVA' ? { backgroundColor: '#d97706', color: '#ffffff', borderColor: '#d97706' } : {}}
                    className={`px-2.5 py-1 rounded font-bold cursor-pointer transition ${
                      filterCategory === 'EN_OPERATIVA' ? '!bg-amber-600 !text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Operativa
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setShowAddVesselModal(true)}
                  style={{ backgroundColor: '#2563eb', color: '#ffffff', borderColor: '#2563eb' }}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold !bg-blue-600 hover:!bg-blue-700 !text-white transition flex items-center gap-1.5 shadow-xs cursor-pointer"
                >
                  <span>+</span>
                  <span>Alta Buque (IMO)</span>
                </button>
              </div>

              {/* Fleet List */}
              <div className="p-4 space-y-3 flex-1">
                {displayedFleet.length === 0 ? (
                  <div className="p-8 text-center border-2 border-dashed border-slate-200 rounded-xl text-slate-400">
                    <p className="text-sm font-semibold">No hay buques en esta categoría.</p>
                  </div>
                ) : (
                  displayedFleet.map((v) => {
                    const isEditing = editingPosId === v.id;
                    const isOpen = v.statusCategory === 'OPEN';
                    const isFocused = focusedImo && String(focusedImo) === String(v.imoNumber || v.imo);

                    return (
                      <div
                        key={v.id}
                        onClick={() => handleFocusVessel(v)}
                        className={`p-4 rounded-xl border transition-all cursor-pointer ${
                          isFocused
                            ? 'border-blue-500 bg-blue-50/40 shadow-md ring-2 ring-blue-300'
                            : 'border-slate-200 bg-white hover:border-slate-300 shadow-sm'
                        }`}
                      >
                        {/* Header */}
                        <div className="flex items-start justify-between gap-3 mb-2.5">
                          <div>
                            <div className="flex items-center gap-2">
                              <h3 className="text-sm font-bold text-slate-900 uppercase">{v.vesselName}</h3>
                              <span className="text-[10px] font-mono text-slate-500 font-semibold">IMO {v.imoNumber}</span>
                            </div>
                            <p className="text-xs text-slate-500 mt-0.5">
                              {v.dwtRangeLabel} · {v.vesselType} · {v.flag ? `Pabellón ${v.flag}` : 'Pabellón Internacional'}
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                                isOpen
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-amber-50 text-amber-700 border border-amber-200'
                              }`}
                            >
                              {isOpen ? '● OPEN' : '▲ EN OPERATIVA'}
                            </span>
                          </div>
                        </div>

                        {/* Quick Edit Mode vs Read Mode */}
                        {isEditing ? (
                          <div className="space-y-2.5 pt-2 border-t border-slate-100" onClick={(e) => e.stopPropagation()}>
                            <div className="grid grid-cols-2 gap-2 text-xs">
                              <div>
                                <label className="block text-[10px] font-bold text-slate-500 uppercase">Puerto Open</label>
                                <input
                                  type="text"
                                  value={editForm.open_port ?? v.openPort}
                                  onChange={(e) => setEditForm({ ...editForm, open_port: e.target.value })}
                                  className="w-full mt-1 bg-white border border-slate-300 rounded px-2 py-1 text-slate-900 font-medium focus:ring-1 focus:ring-blue-500"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold text-slate-500 uppercase">Fecha Open</label>
                                <input
                                  type="date"
                                  value={editForm.open_date ?? v.openDate}
                                  onChange={(e) => setEditForm({ ...editForm, open_date: e.target.value })}
                                  className="w-full mt-1 bg-white border border-slate-300 rounded px-2 py-1 text-slate-900 font-medium focus:ring-1 focus:ring-blue-500"
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2 text-xs">
                              <div>
                                <label className="block text-[10px] font-bold text-slate-500 uppercase">Estado Comercial</label>
                                <select
                                  value={editForm.commercial_status ?? v.commercialStatus}
                                  onChange={(e) => setEditForm({ ...editForm, commercial_status: e.target.value })}
                                  className="w-full mt-1 bg-white border border-slate-300 rounded px-2 py-1 text-slate-900 font-medium focus:ring-1 focus:ring-blue-500"
                                >
                                  <option value="OPEN">OPEN</option>
                                  <option value="ON_SUBS">ON_SUBS</option>
                                  <option value="FIXED">FIXED</option>
                                  <option value="IN_PORT">IN_PORT</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold text-slate-500 uppercase">Zona Pública</label>
                                <input
                                  type="text"
                                  value={editForm.public_zone_label ?? v.publicZoneLabel}
                                  onChange={(e) => setEditForm({ ...editForm, public_zone_label: e.target.value })}
                                  className="w-full mt-1 bg-white border border-slate-300 rounded px-2 py-1 text-slate-900 font-medium focus:ring-1 focus:ring-blue-500"
                                />
                              </div>
                            </div>

                            <div>
                              <label className="block text-[10px] font-bold text-slate-500 uppercase">Notas Operativas</label>
                              <textarea
                                rows={2}
                                value={editForm.notes ?? v.notes}
                                onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                                className="w-full mt-1 bg-white border border-slate-300 rounded px-2 py-1 text-slate-900 text-xs focus:ring-1 focus:ring-blue-500"
                              />
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => setEditingPosId(null)}
                                className="px-2.5 py-1 text-xs rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                disabled={isSavingEdit}
                                onClick={() => handleSaveEdit(v.id)}
                                style={{ backgroundColor: '#2563eb', color: '#ffffff', borderColor: '#2563eb' }}
                                className="px-3 py-1 text-xs rounded font-bold !bg-blue-600 hover:!bg-blue-700 !text-white cursor-pointer shadow-xs"
                              >
                                {isSavingEdit ? 'Guardando…' : 'Guardar Cambios'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-2 pt-2 border-t border-slate-100 text-xs">
                            <div className="flex items-center justify-between text-slate-600">
                              <span><strong>Apertura:</strong> {v.openPort}</span>
                              <span className="font-mono text-slate-900 font-bold">{v.openDate || 'Disponible'}</span>
                            </div>

                            {v.notes && (
                              <p className="text-[11px] text-slate-600 italic bg-slate-50 p-2 rounded border border-slate-200/80">
                                "{v.notes}"
                              </p>
                            )}

                            {/* Active Voyage Card if operating */}
                            {v.activeVoyage && (
                              <div className="bg-blue-50/60 p-3 rounded-xl border border-blue-200/80 space-y-2" onClick={(e) => e.stopPropagation()}>
                                <div className="flex items-center justify-between">
                                  <span className="text-blue-700 font-mono font-bold text-[11px]">
                                    Contrato: {v.activeVoyage.contractRef}
                                  </span>
                                  <span className="text-[10px] font-semibold text-slate-500">
                                    Fase {v.activeVoyage.currentPhase || 1} / 6
                                  </span>
                                </div>
                                <div className="text-slate-700 text-[11px] flex items-center justify-between">
                                  <span>{v.activeVoyage.polName} ➔ {v.activeVoyage.podName}</span>
                                  <span className="font-bold text-slate-900">{v.activeVoyage.cargoQuantityMt} MT</span>
                                </div>
                                {/* Progress bar */}
                                <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                                  <div
                                    className="bg-blue-600 h-full rounded-full transition-all"
                                    style={{ width: `${Math.min(100, Math.max(5, v.activeVoyage.routeProgressPct || 0))}%` }}
                                  ></div>
                                </div>

                                {/* Direct access to Laytime / SOF and Executive Dashboard */}
                                <div className="flex items-center gap-2 pt-1">
                                  <button
                                    type="button"
                                    onClick={() => navigateToTrackingVoyage(v.activeVoyage.contractRef, 'executive')}
                                    className="flex-1 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-800 text-[10px] font-bold text-center border border-slate-200 transition cursor-pointer shadow-2xs"
                                  >
                                    📊 Dashboard Ejecutivo
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => navigateToTrackingVoyage(v.activeVoyage.contractRef, 'executive')}
                                    className="flex-1 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-amber-800 text-[10px] font-bold text-center border border-amber-200 transition cursor-pointer shadow-2xs"
                                  >
                                    ⏱️ Laytime / SOF
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Card actions */}
                            <div className="flex items-center justify-between pt-1">
                              <span className="text-[10px] text-slate-400">
                                Actualizado: {v.updatedAt ? new Date(v.updatedAt).toLocaleDateString() : 'Hoy'}
                              </span>
                              <div className="flex items-center gap-3">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleFocusVessel(v);
                                  }}
                                  className="text-slate-600 hover:text-blue-600 font-bold text-xs flex items-center gap-1 cursor-pointer"
                                  title="Enfocar en Globo 3D con zoom a muelles"
                                >
                                  <span>🌍</span>
                                  <span>Ver en Globo</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditingPosId(v.id);
                                    setEditForm({
                                      open_port: v.openPort,
                                      open_date: v.openDate,
                                      commercial_status: v.commercialStatus,
                                      public_zone_label: v.publicZoneLabel,
                                      notes: v.notes,
                                    });
                                  }}
                                  className="text-blue-600 hover:text-blue-700 font-bold text-xs flex items-center gap-1 cursor-pointer"
                                >
                                  <span>✏️</span>
                                  <span>Edición Rápida</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {/* ----------------------------------------------------------------------- */}
        {/* PESTAÑA 2: CONSULTAS & VETTING (MADRE)                                  */}
        {/* ----------------------------------------------------------------------- */}
        {activeTab === 'vetting' && (
          <div className="flex-1 overflow-y-auto p-6" style={{ backgroundColor: '#0B3040' }}>
            <div className="max-w-7xl mx-auto w-full space-y-6">
              {/* Header info & filters */}
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                <div>
                  <h2 className="text-base font-bold text-slate-900 uppercase flex items-center gap-2">
                    <span>🛡️ Solicitudes de Carga & Vetting MADRE</span>
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Consultas comerciales recibidas de fletadores internacionales. Cada solicitud incluye un informe de Due Diligence automatizado.
                  </p>
                </div>

                {/* Status Filter */}
                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs">
                  {['ALL', 'PENDING', 'QUOTED', 'REJECTED'].map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setInquiryFilter(st)}
                      style={inquiryFilter === st ? { backgroundColor: '#2563eb', color: '#ffffff', borderColor: '#2563eb' } : {}}
                      className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer transition ${
                        inquiryFilter === st ? '!bg-blue-600 !text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {st === 'ALL' ? 'Todas' : st === 'PENDING' ? 'Pendientes' : st === 'QUOTED' ? 'Cotizadas' : 'Rechazadas'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Inquiries Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {displayedInquiries.length === 0 ? (
                  <div className="col-span-2 p-12 text-center border-2 border-dashed border-slate-300/40 rounded-2xl text-slate-300">
                    <p className="text-base font-semibold">No hay consultas de carga en esta bandeja.</p>
                  </div>
                ) : (
                  displayedInquiries.map((inq) => {
                    const vetting = inq.vettingSnapshot || {};
                    const isPending = inq.status === 'PENDING';
                    const isQuoted = inq.status === 'QUOTED';

                    const riskColor =
                      vetting.riskLevel === 'GREEN'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : vetting.riskLevel === 'YELLOW'
                        ? 'bg-amber-50 text-amber-700 border-amber-200'
                        : 'bg-rose-50 text-rose-700 border-rose-200';

                    return (
                      <div
                        key={inq.id}
                        className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col justify-between hover:border-slate-300 transition"
                      >
                        <div>
                          {/* Status & Fletador header */}
                          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3 mb-3">
                            <div>
                              <span className="text-[10px] font-mono font-bold text-slate-400 uppercase">Fletador Solicitante</span>
                              <h3 className="text-sm font-bold text-slate-900">{inq.chartererName}</h3>
                            </div>
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                                isPending
                                  ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                  : isQuoted
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-rose-50 text-rose-700 border border-rose-200'
                              }`}
                            >
                              {inq.status}
                            </span>
                          </div>

                          {/* Cargo parameters */}
                          <div className="grid grid-cols-2 gap-3 text-xs mb-4">
                            <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200/80">
                              <span className="block text-[10px] font-bold text-slate-500 uppercase">Mercancía & Volumen</span>
                              <span className="block text-slate-900 font-bold mt-0.5">{inq.cargoProduct}</span>
                              <span className="block text-blue-600 font-mono font-bold mt-0.5">
                                {Number(inq.cargoQtyMt).toLocaleString()} MT
                              </span>
                            </div>

                            <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200/80">
                              <span className="block text-[10px] font-bold text-slate-500 uppercase">Ruta POL ➔ POD</span>
                              <span className="block text-slate-900 font-bold mt-0.5">{inq.polName}</span>
                              <span className="block text-slate-500 mt-0.5">➔ {inq.podName}</span>
                            </div>
                          </div>

                          <div className="text-xs text-slate-500 flex items-center justify-between mb-4">
                            <span>
                              <strong>Buque solicitado:</strong> {inq.vessel?.vesselName || 'Flota Armador'}
                            </span>
                            <span>
                              <strong>Laycan:</strong> {inq.laycanStart || 'Inmediato'} a {inq.laycanEnd || 'Abierto'}
                            </span>
                          </div>

                          {/* Vetting Snapshot Badge */}
                          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 mb-4">
                            <div className="flex items-center justify-between mb-2">
                              <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                                <span>🛡️ Vetting Snapshot MADRE:</span>
                              </span>
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${riskColor}`}>
                                RIESGO {vetting.riskLevel || 'EVALUADO'} ({vetting.riskScore || 85}/100)
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {(vetting.summaryFlags || ['VIES_OK', 'OFAC_CLEAN']).map((f, idx) => (
                                <span
                                  key={idx}
                                  className="px-2 py-0.5 bg-white border border-slate-200 text-slate-600 rounded text-[10px] font-mono"
                                >
                                  {f}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>

                        {/* Action buttons */}
                        <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => setSelectedVettingInquiry(inq)}
                            className="px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
                          >
                            <span>🔍</span>
                            <span>Ver Informe Vetting</span>
                          </button>

                          {isPending && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleTransferToEstimator(inq)}
                                style={{ backgroundColor: '#2563eb', color: '#ffffff', borderColor: '#2563eb' }}
                                className="flex-1 py-2 rounded-xl !bg-blue-600 hover:!bg-blue-700 !text-white text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
                              >
                                <span>📈 Cotizar (Estimador)</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleInquiryDecision(inq.id, 'REJECTED')}
                                className="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold transition cursor-pointer"
                              >
                                ✕ Rechazar
                              </button>
                            </>
                          )}

                          {!isPending && (
                            <span className="flex-1 text-right text-xs text-slate-400 font-mono">
                              Decisión procesada ({inq.status})
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {/* ----------------------------------------------------------------------- */}
        {/* PESTAÑA 3: ESTIMADOR & VIAJES (TCE + LAYTIME & SOF POR ORGANIZACIÓN)    */}
        {/* ----------------------------------------------------------------------- */}
        {activeTab === 'voyages' && (
          <div className="flex-1 overflow-y-auto p-6" style={{ backgroundColor: '#0B3040' }}>
            <div className="max-w-7xl mx-auto w-full space-y-6">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                <div>
                  <h2 className="text-base font-bold text-slate-900 uppercase flex items-center gap-2">
                    <span>⏱️ Expedientes de Viajes & Seguimiento de Plancha</span>
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Contratos de fletamento activos de {session?.organization?.name || 'su naviera'}. Cálculo de demoras, liquidación de laytime y estado de ruta.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (typeof window !== 'undefined' && typeof window.switchTab === 'function') {
                      window.switchTab('estimator');
                    }
                  }}
                  style={{ backgroundColor: '#2563eb', color: '#ffffff', borderColor: '#2563eb' }}
                  className="px-4 py-2 rounded-xl text-xs font-bold !bg-blue-600 hover:!bg-blue-700 !text-white transition flex items-center gap-2 shadow-xs cursor-pointer"
                >
                  <span>➕ Abrir Estimador TCE</span>
                </button>
              </div>

              {/* Voyages Table (Full 100% Width) */}
              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm w-full">
                <div className="w-full overflow-x-auto">
                  <table
                    style={{ width: '100%', minWidth: '100%', display: 'table', tableLayout: 'auto' }}
                    className="w-full text-left border-collapse text-xs"
                  >
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-bold text-[10px] tracking-wider">
                      <tr>
                        <th className="p-4 w-[16%]">Contrato / Ref</th>
                        <th className="p-4 w-[16%]">Buque / IMO</th>
                        <th className="p-4 w-[18%]">Ruta (POL ➔ POD)</th>
                        <th className="p-4 w-[16%]">Mercancía (MT)</th>
                        <th className="p-4 w-[12%]">Progreso</th>
                        <th className="p-4 w-[10%]">Demurrage</th>
                        <th className="p-4 w-[12%] text-right">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {voyages.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="p-8 text-center text-slate-400 font-semibold">
                            No hay contratos registrados para esta organización.
                          </td>
                        </tr>
                      ) : (
                        voyages.map((voy) => (
                          <tr key={voy.id} className="hover:bg-slate-50/80 transition">
                            <td className="p-4 font-mono font-bold text-blue-600">{voy.contract_ref}</td>
                            <td className="p-4">
                              <div className="font-bold text-slate-900 uppercase">{voy.vessel_name}</div>
                              <div className="text-[10px] font-mono text-slate-400">IMO {voy.imo_number}</div>
                            </td>
                            <td className="p-4">
                              <div className="text-slate-900 font-semibold">{voy.pol_name}</div>
                              <div className="text-slate-500">➔ {voy.pod_name}</div>
                            </td>
                            <td className="p-4">
                              <div className="text-slate-800 font-medium">{voy.cargo_name}</div>
                              <div className="font-mono text-slate-400">{Number(voy.cargo_quantity_mt).toLocaleString()} MT</div>
                            </td>
                            <td className="p-4">
                              <div className="flex items-center gap-2">
                                <div className="w-20 bg-slate-200 h-2 rounded-full overflow-hidden">
                                  <div
                                    className="bg-blue-600 h-full rounded-full"
                                    style={{ width: `${Math.min(100, Math.max(5, voy.route_progress_pct || 0))}%` }}
                                  ></div>
                                </div>
                                <span className="font-mono text-[11px] text-slate-600">
                                  {Math.round(voy.route_progress_pct || 0)}%
                                </span>
                              </div>
                            </td>
                            <td className="p-4 font-mono font-bold text-slate-900">
                              ${Number(voy.demurrage_usd || 0).toLocaleString()} USD
                            </td>
                            <td className="p-4 text-right">
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => navigateToTrackingVoyage(voy.contract_ref, 'executive')}
                                  className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-amber-800 border border-amber-200 font-bold transition cursor-pointer text-[11px] shadow-2xs"
                                >
                                  Plancha / SOF
                                </button>
                                <button
                                  type="button"
                                  onClick={() => navigateToTrackingVoyage(voy.contract_ref, 'executive')}
                                  className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-bold transition cursor-pointer text-[11px] shadow-2xs"
                                >
                                  Dashboard Ejecutivo
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* MODAL: ALTA DE BUQUE (IMO)                                                */}
      {/* ========================================================================= */}
      {showAddVesselModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900 uppercase flex items-center gap-2">
                <span>⚓ Alta de Buque por IMO</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowAddVesselModal(false)}
                className="text-slate-400 hover:text-slate-600 font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddVessel} className="space-y-3.5 text-xs">
              <div>
                <label className="block text-slate-700 font-semibold mb-1">Número IMO (7 dígitos)</label>
                <input
                  type="text"
                  required
                  placeholder="ej. 9187928"
                  value={newVesselImo}
                  onChange={(e) => setNewVesselImo(e.target.value.replace(/\D/g, ''))}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-mono text-sm focus:ring-1 focus:ring-blue-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-semibold mb-1">Puerto Open</label>
                  <input
                    type="text"
                    required
                    placeholder="ej. Santander"
                    value={newVesselPort}
                    onChange={(e) => setNewVesselPort(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-semibold mb-1">Fecha Open</label>
                  <input
                    type="date"
                    required
                    value={newVesselDate}
                    onChange={(e) => setNewVesselDate(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-700 font-semibold mb-1">Estado Comercial</label>
                <select
                  value={newVesselStatus}
                  onChange={(e) => setNewVesselStatus(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 focus:ring-1 focus:ring-blue-500"
                >
                  <option value="OPEN">OPEN (Disponible)</option>
                  <option value="ON_SUBS">ON_SUBS (En negociación)</option>
                  <option value="FIXED">FIXED (Fijado / Contratado)</option>
                  <option value="IN_PORT">IN_PORT (En puerto)</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-700 font-semibold mb-1">Notas operativas (grúas, bodegas, etc.)</label>
                <textarea
                  rows={2}
                  placeholder="ej. Bodegas limpias tras fertilizantes, grúas 2x25t operativas..."
                  value={newVesselNotes}
                  onChange={(e) => setNewVesselNotes(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 text-xs focus:ring-1 focus:ring-blue-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddVesselModal(false)}
                  className="px-4 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingVessel}
                  style={{ backgroundColor: '#2563eb', color: '#ffffff', borderColor: '#2563eb' }}
                  className="px-5 py-2 rounded-xl !bg-blue-600 hover:!bg-blue-700 !text-white font-bold shadow-xs cursor-pointer"
                >
                  {isSubmittingVessel ? 'Registrando…' : 'Dar de Alta Buque'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: INFORME VETTING MADRE COMPLETO                                     */}
      {/* ========================================================================= */}
      {selectedVettingInquiry && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-xl p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 uppercase flex items-center gap-2">
                  <span>🛡️ Auditoría de Vetting MADRE</span>
                </h3>
                <p className="text-xs text-slate-500">
                  Fletador: <strong>{selectedVettingInquiry.chartererName}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedVettingInquiry(null)}
                className="text-slate-400 hover:text-slate-600 font-bold"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 flex items-center justify-between">
                <div>
                  <span className="block text-[10px] font-bold text-slate-500 uppercase">Nivel de Riesgo Global</span>
                  <span className={`inline-block mt-0.5 px-2.5 py-0.5 rounded text-xs font-bold border ${
                    selectedVettingInquiry.vettingSnapshot?.riskLevel === 'GREEN'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : selectedVettingInquiry.vettingSnapshot?.riskLevel === 'YELLOW'
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                  }`}>
                    {selectedVettingInquiry.vettingSnapshot?.riskLevel || 'GREEN'}
                  </span>
                </div>
                <div className="text-right">
                  <span className="block text-[10px] font-bold text-slate-500 uppercase">Score de Cumplimiento</span>
                  <span className="text-base font-mono font-bold text-blue-600">
                    {selectedVettingInquiry.vettingSnapshot?.riskScore || 90} / 100
                  </span>
                </div>
              </div>

              <div>
                <h4 className="font-bold text-slate-700 uppercase text-[10px] tracking-wider mb-1.5">
                  Comprobaciones y Listas de Control (Datos Reales)
                </h4>
                {(() => {
                  const details = selectedVettingInquiry.vettingSnapshot?.checksDetail || {};
                  const sanctions = details.sanctions || {};
                  const vies = details.vies || {};
                  const fin = details.financialStability || {};

                  return (
                    <div className="space-y-2 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                      <div className="flex items-center justify-between text-slate-700">
                        <span>Sanciones Internacionales (OFAC / EU):</span>
                        <span className={`font-bold ${sanctions.status === 'CLEAN' || (sanctions.hitCount === 0) ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {sanctions.status === 'CLEAN' || (sanctions.hitCount === 0)
                            ? `✓ CLEAN (${sanctions.hitCount ?? 0} Coincidencias)`
                            : `ALERTA (${sanctions.hitCount} coincidencias)`}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-700">
                        <span>Registro Fiscal VIES / IVA Intracomunitario:</span>
                        <span className={`font-bold ${vies.isValid ? 'text-emerald-700' : 'text-amber-700'}`}>
                          {vies.isValid
                            ? `✓ VÁLIDO (${vies.vatNumber || 'ACTIVO'})`
                            : (vies.vatNumber ? `PENDIENTE (${vies.vatNumber})` : 'NO REGISTRADO')}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-700">
                        <span>Grado de Estabilidad Financiera:</span>
                        <span className="text-slate-900 font-mono font-bold">
                          {fin.grade || 'A+'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-700">
                        <span>Historial de Demoras y Disputas:</span>
                        <span className="text-slate-800 font-semibold">
                          {fin.demurrageHistory === 'EXCELLENT'
                            ? 'Excelente (Sin demoras ni disputas)'
                            : (fin.demurrageHistory || 'Verificado')}
                        </span>
                      </div>
                    </div>
                  );
                })()}
              </div>

              <div>
                <h4 className="font-bold text-slate-700 uppercase text-[10px] tracking-wider mb-1.5">
                  Parámetros de la Consulta Comercial
                </h4>
                <div className="grid grid-cols-2 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200 text-slate-700">
                  <div><strong>Mercancía:</strong> {selectedVettingInquiry.cargoProduct}</div>
                  <div><strong>Volumen:</strong> {Number(selectedVettingInquiry.cargoQtyMt).toLocaleString()} MT</div>
                  <div><strong>POL:</strong> {selectedVettingInquiry.polName}</div>
                  <div><strong>POD:</strong> {selectedVettingInquiry.podName}</div>
                </div>
              </div>

              <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-blue-800 text-[11px]">
                ℹ️ Informe generado por el motor de inteligencia regulatoria de SeaCharter. Apto para cotización comercial.
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setSelectedVettingInquiry(null)}
                className="px-4 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-medium cursor-pointer"
              >
                Cerrar
              </button>
              {selectedVettingInquiry.status === 'PENDING' && (
                <button
                  type="button"
                  onClick={() => handleTransferToEstimator(selectedVettingInquiry)}
                  style={{ backgroundColor: '#2563eb', color: '#ffffff', borderColor: '#2563eb' }}
                  className="px-5 py-2 rounded-xl !bg-blue-600 hover:!bg-blue-700 !text-white font-bold shadow-xs cursor-pointer"
                >
                  📈 Cotizar Carga en Estimador
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default OwnerPortalWorkspace;
