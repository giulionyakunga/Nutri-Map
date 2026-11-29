module.exports = (sequelize, DataTypes) => {

  // -------------------------------------------------------
  // Reusable Sequelize field definitions
  // -------------------------------------------------------

  const S = (length = 255) => ({
    type: DataTypes.STRING(length),
    allowNull: true
  });

  const T = () => ({
    type: DataTypes.TEXT,
    allowNull: true
  });

  const A = () => ({
    type: DataTypes.ARRAY(DataTypes.STRING),
    allowNull: true
  });

  const N = () => ({
    type: DataTypes.DOUBLE,
    allowNull: true,
    validate: { min: 0 }
  });

  const I = () => ({
    type: DataTypes.INTEGER,
    allowNull: true,
    validate: { min: 0 }
  });

  // -------------------------------------------------------
  // Fields stored as STRING
  // -------------------------------------------------------

  const stringFields = [
    'chair_person_name',
    'secretary_name',
    'treasury_name',
    'business_owner',
    'business_owner_email',
    'organization_type',
    'business_name',
    'tin',
    'contact_person',
    'position',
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
    'processing_capacity_unit',
    'sales_location',
  ];

  // -------------------------------------------------------
  // Fields stored as ARRAY(STRING)
  // These are Kobo select_multiple or multi-value fields.
  // -------------------------------------------------------

  const arrayFields = [
    'registration_type',
    'target_value_chains',
    'milk_production_system',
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
    'top_bottleneck_to_scaling',
  ];

  // -------------------------------------------------------
  // Fields stored as DOUBLE
  // -------------------------------------------------------

  const numberFields = [
    'percent_lost_or_spoiled',
    'farm_flock_fleet_size',
    'average_output_per_season',
    'harvest_cycles_per_year',
    'processing_capacity',
    'herd_size',
    'number_of_lactating_animals',
    'daily_milk_production',
    'daily_milk_collection',
    'daily_milk_starage_capacity',
  ];

  // -------------------------------------------------------
  // Fields stored as INTEGER
  // -------------------------------------------------------

  const integerFields = [
    'number_of_employees',
    'permanent_male_employees',
    'permanent_female_employees',
    'casual_male_employees',
    'casual_female_employees'
  ];

  // -------------------------------------------------------
  // Fields stored as TEXT
  // -------------------------------------------------------

  const textFields = [
    'ownership_type_other',
    'operational_status_other',
    'registration_type_other',
    'target_value_chains_other',
    'milk_production_system_other',
    'raw_produce_sourcing_other',
    'farm_flock_fleet_size_unit_other',
    'average_output_per_season_unit_other',
    'remarks_on_average_output_per_season',
    'production_inputs_other',
    'processing_inputs_other',
    'main_causes_of_loss_other',
    'remarks_on_cycles_per_year',
    'target_consumers_other',
    'sales_channels_other',
    'processing_capacity_unit_other',
    'products_made_other',
    'top_bottleneck_to_scaling_other',
    'general_remarks',
  ];

  // -------------------------------------------------------
  // Build attributes from the field groups
  // -------------------------------------------------------

  const attributes = {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
      allowNull: false
    },

    ...Object.fromEntries(stringFields.map(field => [field, S()])),
    ...Object.fromEntries(arrayFields.map(field => [field, A()])),
    ...Object.fromEntries(numberFields.map(field => [field, N()])),
    ...Object.fromEntries(integerFields.map(field => [field, I()])),
    ...Object.fromEntries(textFields.map(field => [field, T()])),

    // -----------------------------------------------------
    // Contact and registration fields with specific lengths
    // -----------------------------------------------------

    tin: S(50),

    latitude: {
      type: DataTypes.DOUBLE,
      allowNull: false,
      validate: { min: -90, max: 90 }
    },

    longitude: {
      type: DataTypes.DOUBLE,
      allowNull: false,
      validate: { min: -180, max: 180 }
    },

    altitude: {
      type: DataTypes.DOUBLE,
      allowNull: true,
    },

    accuracy: {
      type: DataTypes.DOUBLE,
      allowNull: true,
    },

    location: {
      type: DataTypes.GEOMETRY('POINT', 4326),
      allowNull: true
    },

    // -----------------------------------------------------
    // Fields with specific validation/defaults
    // -----------------------------------------------------

    status: {
      type: DataTypes.STRING(30),
      allowNull: false,
      defaultValue: 'active',
      validate: {
        isIn: [['active', 'inactive']]
      }
    },

    source: {
      type: DataTypes.STRING(100),
      allowNull: false,
      defaultValue: 'Field data collection'
    },

    created_by: {
      type: DataTypes.STRING(150),
      allowNull: true
    },

    organization_type2: {
      type: DataTypes.STRING(50),
      allowNull: true,
      validate: {
        isIn: [[
          null,
          'company',
          'cooperative',
          'farmer_group',
          'youth_group',
          'women_group'
        ]]
      }
    },

    percentage_score: {
      type: DataTypes.DOUBLE,
      allowNull: true,
      validate: { min: 0, max: 100 }
    },

    attachments: A()
  };

  const RawMaterialProducer = sequelize.define(
    'raw_material_producer',
    attributes,
    {
      tableName: 'raw_material_producers',
      underscored: true,

      createdAt: 'created_at',
      updatedAt: 'updated_at',

      hooks: {
        beforeValidate: (producer) => {
          if (
            producer.latitude !== undefined &&
            producer.latitude !== null &&
            producer.longitude !== undefined &&
            producer.longitude !== null
          ) {
            producer.location = {
              type: 'Point',
              coordinates: [
                producer.longitude,
                producer.latitude
              ]
            };
          }
        }
      }
    }
  );

  RawMaterialProducer.associate = (models) => {
    RawMaterialProducer.belongsTo(models.user, {
      foreignKey: 'created_by',
      as: 'creator'
    });

    // Foreign keys are unchanged (producer_id) because they live on the
    // product / certification / survey tables, which were not renamed.
    RawMaterialProducer.hasMany(models.product, {
      foreignKey: 'producer_id',
      onDelete: 'CASCADE'
    }); 

    RawMaterialProducer.hasMany(models.certification, {
      foreignKey: 'producer_id',
      onDelete: 'CASCADE'
    });

    RawMaterialProducer.hasMany(models.survey, {
      foreignKey: 'producer_id',
      onDelete: 'CASCADE'
    });
  };

  return RawMaterialProducer;
};
