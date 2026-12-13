const { Op } = require('sequelize');
const path = require('path');
const fs = require('fs').promises;

const db = require('../../../models');
const { buildPaginatedResponse } = require('../../utils/pagination');

// NOTE: the model file must register itself as `raw_material_producer`
// (sequelize.define('raw_material_producer', ..., { tableName: 'raw_material_producers' })).
// The uploaded model still uses define('producer'), which would collide with the
// existing producer model.
const Model = () => db.raw_material_producer;

// -------------------------------------------------------
// Query helpers
// -------------------------------------------------------

function parseBbox(bboxParam) {
  if (!bboxParam) return null;
  const parts = String(bboxParam).split(',').map(Number);
  if (parts.length !== 4 || parts.some(Number.isNaN)) return null;
  const [minLon, minLat, maxLon, maxLat] = parts;
  return { minLon, minLat, maxLon, maxLat };
}

// The model stores region / district / ward as plain strings (no *_id columns),
// so filters match on the name, case-insensitively.
function buildWhere(filters = {}) {
  const where = { status: filters.status || 'active' };

  if (filters.region) where.region = { [Op.iLike]: String(filters.region) };
  if (filters.district) where.district = { [Op.iLike]: String(filters.district) };
  if (filters.ward) where.ward = { [Op.iLike]: String(filters.ward) };
  if (filters.entityType) where.entity_type = filters.entityType;
  if (filters.valueChain) where.target_value_chains = { [Op.contains]: [String(filters.valueChain)] };

  if (filters.search) {
    const term = `%${filters.search}%`;
    where[Op.or] = [
      { business_name: { [Op.iLike]: term } },
      { business_owner: { [Op.iLike]: term } },
      { contact_person: { [Op.iLike]: term } }
    ];
  }

  const bbox = parseBbox(filters.bbox);
  if (bbox) {
    where.latitude = { [Op.between]: [bbox.minLat, bbox.maxLat] };
    where.longitude = { [Op.between]: [bbox.minLon, bbox.maxLon] };
  }
  return where;
}

async function list({ page, limit, offset, filters }) {
  // const { rows, count } = await Model().findAndCountAll({
  //   where: buildWhere(filters),
  //   limit,
  //   offset,
  //   order: [['created_at', 'DESC']]
  // });

  const producers = await Model().findAll({
    // where: buildWhere(filters),
    // limit,
    // offset,
    order: [['created_at', 'DESC']]
  });

  return buildPaginatedResponse(producers, producers.length, page, limit);  
}

async function listAsGeoJson(filters) {
  const producers = await Model().findAll({
    where: buildWhere(filters),
    limit: 5000,
    attributes: [
      'id', 'business_name', 'business_owner', 'contact_person', 'phone',
      'entity_type', 'operational_status', 'target_value_chains',
      'latitude', 'longitude'
    ]
  });

  return {
    type: 'FeatureCollection',
    features: producers.map((p) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [p.longitude, p.latitude] },
      properties: {
        id: p.id,
        businessName: p.business_name,
        businessOwner: p.business_owner,
        contactPerson: p.contact_person,
        phone: p.phone,
        entityType: p.entity_type,
        operationalStatus: p.operational_status,
        targetValueChains: p.target_value_chains
      }
    }))
  };
}

async function getById(id) {
  return Model().findByPk(id);
}

async function getFullProfile(id) {
  return Model().findByPk(id, {
    include: [
      { model: db.certification },
      { model: db.product },
      { model: db.survey }
    ]
  });
}

// -------------------------------------------------------
// Kobo attachment download
// -------------------------------------------------------

const downloadKoboImages = async (data) => {
  const imageDirectory = path.resolve(process.cwd(), 'images');
  await fs.mkdir(imageDirectory, { recursive: true });

  const attachments = Array.isArray(data) ? data : data?._attachments;
  if (!Array.isArray(attachments)) return [];

  const token = process.env.KOBO_API_TOKEN;
  const headers = token ? { Authorization: `Token ${token}` } : {};
  const downloadedFiles = [];

  for (let index = 0; index < attachments.length; index++) {
    const att = attachments[index];
    if (!att || att.is_deleted === true) continue;

    // path.basename prevents a crafted filename from escaping the images folder
    const displayName = att.media_file_basename && path.basename(att.media_file_basename);
    const downloadUrl = att.download_medium_url || att.download_url;

    if (!displayName || !downloadUrl) {
      console.log(`[${index}] Skipping attachment (missing name or URL)`);
      continue;
    }

    try {
      const response = await fetch(downloadUrl, { headers });

      if (!response.ok) {
        console.error(`[${index}] HTTP ${response.status} for ${displayName}`);
        continue;
      }

      if ((response.headers.get('content-type') || '').includes('application/json')) {
        console.error(`[${index}] JSON error body returned for ${displayName}`);
        continue;
      }

      const buffer = Buffer.from(await response.arrayBuffer());
      await fs.writeFile(path.join(imageDirectory, displayName), buffer);
      downloadedFiles.push(displayName);
    } catch (error) {
      console.error(`[${index}] Error downloading ${displayName}:`, error.message);
    }
  }

  console.log(`Downloaded ${downloadedFiles.length}/${attachments.length} attachments`);
  return downloadedFiles;
};

// -------------------------------------------------------
// Kobo value conversion helpers
// -------------------------------------------------------

const isEmpty = (value) =>
  value === undefined ||
  value === null ||
  (typeof value === 'string' && value.trim() === '') ||
  value === 'None' ||
  value === 'NA';

const toText = (value) => {
  if (isEmpty(value)) return undefined;
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean).join(', ');
  return String(value).trim();
};

// Kobo select_multiple: "choice_one choice_two" (underscores belong to the choice names)
const toKoboArray = (value) => {
  if (isEmpty(value)) return undefined;
  const result = (Array.isArray(value) ? value.map(String) : String(value).split(/\s+/))
    .map((v) => v.trim())
    .filter(Boolean);
  return result.length ? result : undefined;
};

// Free-text lists such as "JANUARY, FEBRUARY" or "June, July, August"
const toMonthArray = (value) => {
  if (isEmpty(value)) return undefined;
  const result = (Array.isArray(value) ? value.map(String) : String(value).split(/[,\s]+/))
    .map((v) => v.trim())
    .filter(Boolean)
    .map((v) => v.charAt(0).toUpperCase() + v.slice(1).toLowerCase());
  return result.length ? result : undefined;
};

const toNumber = (value) => {
  if (isEmpty(value)) return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
};

const toInteger = (value) => {
  const number = toNumber(value);
  return number !== undefined && Number.isInteger(number) ? number : undefined;
};

const toTitleCase = (value) => {
  if (isEmpty(value)) return undefined;
  return String(value)
    .replace(/[-_]+/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
};

// -------------------------------------------------------
// Kobo submission -> model payload
// -------------------------------------------------------

function koboToPayload(data, userId) {
  const payload = {
    created_by: userId ?? null,
    source: 'kobotoolbox'
  };

  const raw = (key) => (isEmpty(data?.[key]) ? undefined : data[key]);
  const set = (column, value) => { if (value !== undefined) payload[column] = value; };

  const text = (column, key) => set(column, toText(raw(key)));
  const array = (column, key) => set(column, toKoboArray(raw(key)));
  const months = (column, key) => set(column, toMonthArray(raw(key)));
  const number = (column, key) => set(column, toNumber(raw(key)));
  const integer = (column, key) => set(column, toInteger(raw(key)));

  // ---- Section 1: enterprise profile ----
  text('business_name', 'section1/enterprise');
  text('chair_person_name', 'section1/Name_of_Chairperson');
  text('secretary_name', 'section1/Name_of_secretary');
  text('treasury_name', 'section1/Name_of_treasury');
  text('region', 'section1/region');
  text('district', 'section1/district');
  text('ward', 'section1/Ward');
  text('street', 'section1/Street_Village');

  payload.region = toTitleCase(payload.region);
  payload.district = toTitleCase(payload.district);
  payload.ward = toTitleCase(payload.ward);
  if (payload.region === undefined) delete payload.region;
  if (payload.district === undefined) delete payload.district;
  if (payload.ward === undefined) delete payload.ward;

  text('entity_type', 'section1/role');
  text('ownership_type', 'section1/ownership');
  text('ownership_type_other', 'section1/Specify_other_form_of_ownership');
  text('operational_status', 'section1/status');
  text('operational_status_other', 'section1/Specify_other_status');

  array('registration_type', 'section1/registration');
  text('registration_type_other', 'section1/Specify_other_regist_tion_Certification');

  integer('permanent_male_employees', 'section1/permanent_male');
  integer('permanent_female_employees', 'section1/permanent_female');
  integer('casual_male_employees', 'section1/casual_male');
  integer('casual_female_employees', 'section1/casual_female');
  integer('number_of_employees', 'section1/total_workforce');

  // ---- Section 2: value chains, sourcing, seasonality, losses ----
  array('target_value_chains', 'section2/value_chains');
  text('target_value_chains_other', 'section2/Specify_of_target_value_chains_covered');
  array('milk_production_system', 'section2/milk_system');
  text('milk_production_system_other', 'section2/Specify_other_type_o_lk_production_system');
  array('raw_produce_sourcing', 'section2/raw_source');
  text('raw_produce_sourcing_other', 'section2/Specify_other_raw_produce_source');
  months('peak_months', 'section2/_8_Peak_supply_months');
  months('shortage_months', 'section2/Low_supply_Price_spike_months');
  array('production_inputs', 'section2/production_inputs');
  text('production_inputs_other', 'section2/Specify_other_key_in_used_for_production');
  array('processing_inputs', 'section2/processing_inputs');
  text('processing_inputs_other', 'section2/Specify_other_key_in_used_for_processing');
  number('percent_lost_or_spoiled', 'section2/loss_percent');
  array('main_causes_of_loss', 'section2/loss_causes');
  text('main_causes_of_loss_other', 'section2/Other_causes_of_loss_or_spoilage');

  // ---- Section 3: production and value addition ----
  number('farm_flock_fleet_size', 'section3/area_flock_fleet');
  text('farm_flock_fleet_size_unit', 'section3/area_flock_fleet_unit');
  text('farm_flock_fleet_size_unit_other', 'section3/Specify_other_unit');

  number('average_output_per_season', 'section3/average_output');
  text('average_output_per_season_unit', 'section3/average_output_unit');
  text('average_output_per_season_unit_other', 'section3/Specify_other_unit_001');
  text('remarks_on_average_output_per_season', 'section3/Please_provide_notes_animals_acre_etc');

  number('harvest_cycles_per_year', 'section3/cycles_year');
  text('remarks_on_cycles_per_year', 'section3/Remarks_on_cycles_year');

  text('value_addition', 'section3/Do_you_process_value_addition');
  number('processing_capacity', 'section3/installed_capacity');
  text('processing_capacity_unit', 'section3/installed_capacity_unit');
  text('processing_capacity_unit_other', 'section3/Specify_other_unit_of_measurement');

  array('products_made', 'section3/products');
  text('products_made_other', 'section3/other_products');
  array('target_consumers', 'section3/_13_Who_Are_You_Targeting_to_P');
  text('target_consumers_other', 'section3/Specify_other_target_of_your_produce');

  // ---- Section 4: sales ----
  array('sales_channels', 'section4/sales_channels');
  // The model attribute is currently declared as 'sales_location ' (trailing space) - fix it there.
  text('sales_location', 'section4/sales_locations');
  array('top_bottleneck_to_scaling', 'section4/_16_Top_bottlenecks_ling_supply_or_sales');
  text('top_bottleneck_to_scaling_other', 'section4/Specify_other_top_bottleneck');
  text('general_remarks', 'section4/General_notes_remar_espondent_enumerator');

  // ---- Contact person (nested group) ----
  text('contact_person', 'section4/group_va9ka28/Name_of_a_contact_person');
  text('position', 'section4/group_va9ka28/Position_of_a_contact_person_person');
  text('phone', 'section4/group_va9ka28/Phone_number');
  text('email', 'section4/group_va9ka28/E_mail_address');

  // ---- GPS ----
  let latitude;
  let longitude;
  let altitude;
  let accuracy;

  // "lat lon altitude accuracy" - altitude and accuracy only exist in this string
  const gpsParts = raw('section1/gps') ? String(raw('section1/gps')).trim().split(/\s+/) : [];
  altitude = toNumber(gpsParts[2]);
  accuracy = toNumber(gpsParts[3]);

  if (Array.isArray(data?._geolocation)) {
    latitude = toNumber(data._geolocation[0]);
    longitude = toNumber(data._geolocation[1]);
  }

  // "lat lon altitude accuracy"
  if (latitude === undefined || longitude === undefined) {
    latitude = toNumber(gpsParts[0]);
    longitude = toNumber(gpsParts[1]);
  }

  set('latitude', latitude);
  set('longitude', longitude);
  set('altitude', altitude);
  set('accuracy', accuracy);

  return payload;
}

function validatePayload(payload) {
  const errors = [];

  console.log('payload.business_name : ', payload.business_name);
  console.log('payload.contact_person : ', payload.contact_person);

  if (!payload.business_name) {
    if (!payload.contact_person) errors.push('Business name is missing');
  }
  if (!payload.region) errors.push('Region is missing');
  if (!payload.district) errors.push('District is missing');
  if (!payload.ward) errors.push('Ward is missing');

  if (payload.latitude === undefined || payload.latitude < -90 || payload.latitude > 90) {
    errors.push('A valid latitude is required');
  }
  if (payload.longitude === undefined || payload.longitude < -180 || payload.longitude > 180) {
    errors.push('A valid longitude is required');
  }

  if (errors.length) {
    const error = new Error(errors.join('; '));
    error.status = 422;
    error.details = errors;
    throw error;
  }
}

async function create(data, userId) {
  const submissionId = String(data?._id ?? '');
  console.log('Creating raw material producer from Kobo submission:', submissionId);

  // Kobo retries failed deliveries, so ignore a submission we already stored.
  if (submissionId) {
    const existing = await db.survey.findOne({
      where: { kobotoolbox_submission_id: submissionId }
    });
    if (existing) {
      const producer = await Model().findByPk(existing.producer_id);
      if (producer) return producer;
    }
  }
 
  const payload = koboToPayload(data, userId);

  // Reject bad submissions before spending time on image downloads.
  validatePayload(payload);

  if (!payload.business_name) {
    payload.business_name = payload.contact_person + ' - No business name';
  } 

  // 1. Download the images first ...
  payload.attachments = await downloadKoboImages(data);

  // 2. ... print them ...
  console.log('Finished downloading Kobo attachments.');
  console.log(payload.business_name, ' => ', payload.attachments);
  console.log('payload : ', payload);

  // 3. ... and only then create the raw_material_producer.
  return db.sequelize.transaction(async (transaction) => {
    const producer = await Model().create(payload, { transaction });

    await db.survey.create(
      {
        producer_id: producer.id,
        kobotoolbox_submission_id: submissionId,
        enumerator: toText(data?.['section1/enumerator'])
      },
      { transaction }
    );

    if(producer) {
      console.log('Raw material producer was created successfully');
    }

    return producer;
  });
}

// -------------------------------------------------------
// Update / remove
// -------------------------------------------------------

const UPDATABLE_COLUMNS = [
  'chair_person_name', 'secretary_name', 'treasury_name', 'position',
  'altitude', 'accuracy', 'operational_status_other',
  'milk_production_system', 'milk_production_system_other',
  'processing_inputs_other', 'main_causes_of_loss_other',
  'remarks_on_average_output_per_season', 'processing_capacity_unit', 'processing_capacity_unit_other',
  'products_made_other', 'top_bottleneck_to_scaling', 'top_bottleneck_to_scaling_other',
  'general_remarks', 'attachments',
  'first_name', 'middle_name', 'last_name', 'business_owner', 'business_owner_email',
  'organization_type', 'organization_type2', 'business_name', 'tin', 'contact_person',
  'phone', 'email', 'region', 'district', 'ward', 'street', 'latitude', 'longitude',
  'entity_type', 'ownership_type', 'ownership_type_other', 'operational_status',
  'registration_type', 'registration_type_other',
  'target_value_chains', 'target_value_chains_other',
  'raw_produce_sourcing', 'raw_produce_sourcing_other',
  'peak_months', 'shortage_months',
  'production_inputs', 'production_inputs_other',
  'processing_inputs', 'processing_inputs_other',
  'percent_lost_or_spoiled', 'main_causes_of_loss',
  'farm_flock_fleet_size', 'farm_flock_fleet_size_unit', 'farm_flock_fleet_size_unit_other',
  'average_output_per_season', 'average_output_per_season_unit', 'average_output_per_season_unit_other',
  'harvest_cycles_per_year', 'remarks_on_cycles_per_year',
  'value_addition', 'processing_capacity', 'products_made',
  'drying_dehydration_methods', 'thermal_fish_processing_methods', 'milling_wet_processing_methods',
  'dedicated_hygienic_processing', 'cold_storage_facility_availability',
  'dry_storage_facility_availability', 'dryer_dehydrator_availability',
  'milling_pulping_packaging_machinery_availability', 'transport_vehicle_availability',
  'target_consumers', 'target_consumers_other', 'sales_channels', 'sales_location',
  'number_of_employees', 'permanent_male_employees', 'permanent_female_employees',
  'casual_male_employees', 'casual_female_employees',
  'percentage_score', 'status', 'source'
];

const camelToSnake = (s) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

// Accepts both camelCase (businessName) and snake_case (business_name) keys.
const UPDATABLE_FIELDS = Object.fromEntries(
  UPDATABLE_COLUMNS.flatMap((column) => [
    [column, column],
    [column.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase()), column]
  ])
);

async function update(id, data) {
  const producer = await Model().findByPk(id);
  if (!producer) return null;

  const patch = {};
  for (const [key, value] of Object.entries(data || {})) {
    const column = UPDATABLE_FIELDS[key] || UPDATABLE_FIELDS[camelToSnake(key)];
    if (column && value !== undefined) patch[column] = value;
  }

  await producer.update(patch);
  return getById(id);
}

// Soft delete
async function remove(id) {
  const producer = await Model().findByPk(id);
  if (!producer) return null;
  await producer.update({ status: 'inactive' });
  return true;
}

module.exports = { list, listAsGeoJson, getById, getFullProfile, create, update, remove };
