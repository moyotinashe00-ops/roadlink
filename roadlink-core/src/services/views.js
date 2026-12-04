// Response shapes. Citizens get a minimal "public" view; staff get the full incident.
// The public view's field names are exactly what the Flutter app's Incident.fromJson reads.

const iso = (v) => (v ? new Date(v).toISOString() : null);

// Patient vitals are clinical data. Only the dispatch desk, the crew that recorded them and the
// hospital the patient is going to may see them (NFR6); police and citizens never do.
const VITALS_AUDIENCES = ['dispatcher', 'admin', 'ambulance', 'hospital'];

function latestVitals(r) {
  if (r.vit_recorded_at == null) return null;
  return {
    pulse_bpm: r.vit_pulse_bpm,
    systolic_bp: r.vit_systolic_bp,
    diastolic_bp: r.vit_diastolic_bp,
    spo2_percent: r.vit_spo2_percent,
    consciousness: r.vit_consciousness,
    recorded_at: iso(r.vit_recorded_at),
  };
}

// The stages an incident has actually passed through, in the order they happened. The single `status` can move
// backwards (the hospital may be notified before the ambulance reaches the scene), so a citizen's screen must not
// infer "everything up to here is done" from it.
function milestones(r) {
  const m = typeof r.milestones === 'string' ? JSON.parse(r.milestones) : r.milestones;
  return Array.isArray(m) ? m.map((x) => ({ status: x.status, at: iso(x.at) })) : [];
}

/** The extra ambulances on an incident (beyond the lead crew), from the row's JSON column. */
function extraAmbulances(r) {
  const x = typeof r.extra_ambulances === 'string' ? JSON.parse(r.extra_ambulances) : r.extra_ambulances;
  return Array.isArray(x)
    ? x.map((e) => ({
      ambulance_id: e.ambulance_id, plate_number: e.plate_number, state: e.state, eta_minutes: e.eta_minutes, eta_source: e.eta_source,
      assigned_at: iso(e.assigned_at),
      // This crew's own destination, when dispatch sent its patient somewhere other than the lead hospital.
      hospital: e.hospital_id
        ? {
          hospital_id: e.hospital_id, name: e.hospital_name, state: e.hospital_state, eta_minutes: e.hospital_eta_minutes,
          assigned_at: iso(e.hospital_assigned_at), phone: e.hospital_phone, lat: e.hospital_lat, lng: e.hospital_lng,
          bay_reserved: Boolean(e.bay_reserved), note: e.hospital_note || null,
        }
        : null,
    }))
    : [];
}

function publicView(r) {
  return {
    id: r.id,
    reference_number: r.reference_number,
    lat: r.lat,
    lng: r.lng,
    location_accuracy: r.location_accuracy,
    victim_count: r.victim_count,
    severity: r.severity,
    description: r.description,
    status: r.status,
    created_at: iso(r.created_at),
    // how a closed incident ended: completed | no_transport | false_alarm | cancelled
    outcome: r.status === 'closed' ? r.close_outcome || null : null,
    milestones: milestones(r),
  };
}

/**
 * audience: 'dispatcher' (sees reporter phone) or anything else (phone withheld); see VITALS_AUDIENCES for vitals.
 * opts.ambulanceId: the viewer's ambulance. When it is one of the extra crews, `assignment.ambulance` describes that
 * crew (its own state and ETA, `role: 'additional'`) so the crew app needs no special handling, and the lead crew
 * moves to `assignment.lead_ambulance`.
 */
function staffView(r, audience, opts = {}) {
  const extras = extraAmbulances(r);
  const out = {
    ...publicView(r),
    location_label: r.location_label,
    verified_victim_count: r.verified_victim_count,
    hazard_notes: r.hazard_notes,
    has_photo: r.has_photo,
    source: r.source,
    report_count: r.report_count,
    is_practice: Boolean(r.is_practice), // made while the server was in training mode
    updated_at: iso(r.updated_at),
    closed_at: iso(r.closed_at),
    case_reference: r.case_reference || null,
    // `severity` is what staff act on. `reported_severity` is what the citizens said, kept even after an officer
    // corrects it at the scene (`severity_confirmed`).
    reported_severity: r.reported_severity || r.severity,
    severity_confirmed: Boolean(r.severity_confirmed),
    // Set once when no ambulance was assigned in time; null again as soon as one is.
    ambulance_alert_at: r.ambulance_id ? null : iso(r.ambulance_alert_at),
    assignment: {
      police: r.police_unit_id ? { unit_id: r.police_unit_id, name: r.police_unit_name, state: r.police_state } : null,
      ambulance: r.ambulance_id
        ? {
          ambulance_id: r.ambulance_id, plate_number: r.ambulance_plate, state: r.ambulance_state, eta_minutes: r.ambulance_eta_minutes,
          eta_source: r.ambulance_eta_source || 'estimate', assigned_at: iso(r.ambulance_assigned_at), role: 'lead',
        }
        : null,
      // Further crews sent to the same incident, each with its own progress.
      extra_ambulances: extras,
      hospital: r.hospital_id
        ? {
          hospital_id: r.hospital_id, name: r.hospital_name, state: r.hospital_state, eta_minutes: r.hospital_eta_minutes,
          eta_source: r.hospital_eta_source || 'estimate', assigned_at: iso(r.hospital_assigned_at), phone: r.hospital_phone,
          lat: r.hospital_lat, lng: r.hospital_lng,
          // A trauma bay is being held for this patient; `note` is the reason when the hospital turned them away.
          bay_reserved: Boolean(r.bay_reserved), note: r.hospital_note || null,
        }
        : null,
    },
  };

  // An additional crew sees itself as "the" ambulance, heading to its own hospital if dispatch gave it one.
  const mine = opts.ambulanceId && opts.ambulanceId !== r.ambulance_id ? extras.find((e) => e.ambulance_id === opts.ambulanceId) : null;
  if (mine) {
    const { hospital, ...crew } = mine;
    out.assignment.lead_ambulance = out.assignment.ambulance;
    out.assignment.ambulance = { ...crew, role: 'additional' };
    if (hospital) out.assignment.hospital = { ...hospital, role: 'additional' };
  }
  // A hospital that receives only an additional crew sees that crew's patient as its incoming patient.
  const ours = opts.hospitalId && opts.hospitalId !== r.hospital_id ? extras.find((e) => e.hospital && e.hospital.hospital_id === opts.hospitalId) : null;
  if (ours) {
    const { hospital, ...crew } = ours;
    out.assignment.lead_ambulance = out.assignment.ambulance;
    out.assignment.ambulance = { ...crew, role: 'additional' };
    out.assignment.hospital = { ...hospital, role: 'additional' };
  }

  if (audience === 'dispatcher') {
    out.reporter_phone = r.reporter_phone;
    out.open_followups = r.open_followups || 0; // dispatcher notes still to do (see the shift handover)
  }
  if (audience === 'admin') out.open_followups = r.open_followups || 0;
  if (VITALS_AUDIENCES.includes(audience)) out.latest_vitals = latestVitals(r);

  return out;
}

module.exports = { publicView, staffView, extraAmbulances, VITALS_AUDIENCES };
