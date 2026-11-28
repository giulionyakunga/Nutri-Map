'use strict';

/**
 * Creates the raw_material_producers table.
 * Column definitions mirror models/raw_material_producer.js.
 */
 
const stringFields = [
  'first_name',
  'middle_name',
  'last_name',
  'business_owner',
  'business_owner_email',
  'organization_type',
  'business_name',
  'contact_person',
  'phone',
  'email',
  'region',
  'district',
  'ward',
  'street',
  'entity_type',
  'ownership_type',
  'operational_status',
  'dedicated_hygienic_processing',
  'cold_storage_facility_availability',
  'dry_storage_facility_availability',
  'dryer_dehydrator_availability',
  'milling_pulping_packaging_machinery_availability',
  'transport_vehicle_availability',
  'farm_flock_fleet_size_unit',
  'average_output_per_season_unit',
  'value_addition',
  'processing_capacity',
  'sales_location'
];

const arrayFields = [
  'registration_type',
  'target_value_chains',
  'raw_produce_sourcing',
  'peak_months',
  'shortage_months',
  'production_inputs',
  'processing_inputs',
  'main_causes_of_loss',
  'drying_dehydration_methods',
  'thermal_fish_processing_methods',
  'milling_wet_processing_methods',
  'products_made',
  'target_consumers',
  'sales_channels',
  'attachments'
];

const doubleFields = [
  'percent_lost_or_spoiled',
  'farm_flock_fleet_size',
  'average_output_per_season',
  'harvest_cycles_per_year'
];

const integerFields = [
  'number_of_employees',
  'permanent_male_employees',
  'permanent_female_employees',
  'casual_male_employees',
  'casual_female_employees'
];

const textFields = [
  'ownership_type_other',
  'registration_type_other',
  'target_value_chains_other',
  'raw_produce_sourcing_other',
  'farm_flock_fleet_size_unit_other',
  'average_output_per_season_unit_other',
  'production_inputs_other',
  'processing_inputs_other',
  'remarks_on_cycles_per_year',
  'target_consumers_other'
];

module.exports = {
  async up(queryInterface, Sequelize) {
    // Needed for the GEOMETRY(POINT, 4326) column
    await queryInterface.sequelize.query('CREATE EXTENSION IF NOT EXISTS postgis;');

    const columns = {
      id: {
        type: Sequelize.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false
      },

      ...Object.fromEntries(
        stringFields.map((f) => [f, { type: Sequelize.STRING(255), allowNull: true }])
      ),
      ...Object.fromEntries(
        arrayFields.map((f) => [f, { type: Sequelize.ARRAY(Sequelize.STRING), allowNull: true }])
      ),
      ...Object.fromEntries(
        doubleFields.map((f) => [f, { type: Sequelize.DOUBLE, allowNull: true }])
      ),
      ...Object.fromEntries(
        integerFields.map((f) => [f, { type: Sequelize.INTEGER, allowNull: true }])
      ),
      ...Object.fromEntries(
        textFields.map((f) => [f, { type: Sequelize.TEXT, allowNull: true }])
      ),

      tin: { type: Sequelize.STRING(50), allowNull: true },

      latitude: { type: Sequelize.DOUBLE, allowNull: false },
      longitude: { type: Sequelize.DOUBLE, allowNull: false },
      location: { type: Sequelize.GEOMETRY('POINT', 4326), allowNull: true },

      status: {
        type: Sequelize.STRING(30),
        allowNull: false,
        defaultValue: 'active'
      },
      source: {
        type: Sequelize.STRING(100),
        allowNull: false,
        defaultValue: 'Field data collection'
      },
      // Kept as STRING(150) to match the model. It is not a database foreign key.
      created_by: { type: Sequelize.STRING(150), allowNull: true },

      organization_type2: { type: Sequelize.STRING(50), allowNull: true },
      percentage_score: { type: Sequelize.DOUBLE, allowNull: true },

      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
      }
    };

    await queryInterface.createTable('raw_material_producers', columns);

    // Indexes for the filters and map queries used by the service
    await queryInterface.addIndex('raw_material_producers', ['status']);
    await queryInterface.addIndex('raw_material_producers', ['region', 'district', 'ward']);
    await queryInterface.addIndex('raw_material_producers', ['business_name']);
    await queryInterface.addIndex('raw_material_producers', ['latitude', 'longitude']);
    await queryInterface.addIndex('raw_material_producers', ['location'], {
      using: 'GIST',
      name: 'raw_material_producers_location_gist'
    });
    await queryInterface.addIndex('raw_material_producers', ['target_value_chains'], {
      using: 'GIN',
      name: 'raw_material_producers_value_chains_gin'
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('raw_material_producers');
  }
};
