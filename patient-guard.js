// Keeps every entry attached to the right person.
function localDate(d = new Date()) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

async function fillPatientSelect(select, selectedId) {
  const patients = await DB.getPatients();
  select.innerHTML = '';
  select.add(new Option('Choose who this is for', ''));
  patients.forEach(p => select.add(new Option(p.name, p.id)));
  if (selectedId) select.value = selectedId;
  return patients;
}

// Picks a profile only when it is clear who was meant. Otherwise returns ''.
function matchSpokenPatient(patients, transcript, aiName) {
  const words = ' ' + String(transcript).toLowerCase().replace(/['’]s\b/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ') + ' ';
  const first = p => String(p.name || '').trim().toLowerCase().split(/\s+/)[0];
  const named = patients.filter(p => first(p) && words.includes(' ' + first(p) + ' '));
  if (named.length === 1) return named[0].id;
  if (named.length > 1 || patients.length !== 1) return '';
  const other = String(aiName || '').trim().toLowerCase();
  return (!other || other === 'myself' || other === 'me') ? patients[0].id : '';
}

// Saves one symptom for one named profile. Stops on any database error.
async function saveVoiceSymptom(patientId, { symptom, severity, overall, notes, who }) {
  const cfg = await _supa.from('symptom_config').select('*').eq('patient_id', patientId);
  if (cfg.error) throw cfg.error;
  const rows = cfg.data || [];
  let row = rows.find(r => String(r.label).trim().toLowerCase() === symptom.toLowerCase());
  if (!row) {
    row = { patient_id: patientId, symptom_id: 'voice_' + Date.now(), label: symptom, icon: '🎤', is_custom: true, sort_order: rows.length };
    const added = await _supa.from('symptom_config').insert(row);
    if (added.error) throw added.error;
  }

  const date = localDate();
  const found = await _supa.from('symptom_entries').select('*').eq('patient_id', patientId).eq('entry_date', date).maybeSingle();
  if (found.error) throw found.error;
  const old = found.data || {};
  const symptoms = { ...(old.symptoms || {}) };
  symptoms[row.symptom_id] = Math.max(symptoms[row.symptom_id] || 0, severity); // keeps the day's worst
  const time = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const line = `[${time}] ${who}: ${symptom} (${severity}/10)${notes ? ' — ' + notes : ''}`;
  const entry = {
    patient_id: patientId, entry_date: date, symptoms,
    overall: overall || old.overall || null,
    interference: old.interference || {},
    notes: [old.notes, line].filter(Boolean).join('\n'),
    saved_at: new Date().toISOString()
  };
  const saved = await _supa.from('symptom_entries').upsert(entry, { onConflict: 'patient_id,entry_date' });
  if (saved.error) throw saved.error;
  return { entry, row };
}
