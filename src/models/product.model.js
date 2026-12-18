const mongoose = require('mongoose');
const { toJSON } = require('./plugins');

const monthPriceSchema = new mongoose.Schema(
  {
    month_name: String,
    price: String,
    cancel_price: String,
    months_id: String,
    product_months_id: String,
  },
  { _id: false }
);

const imageSchema = new mongoose.Schema(
  {
    product_image_id: String,
    image: String,
  },
  { _id: false }
);

const productDetailSchema = new mongoose.Schema(
  {
    specification_id: { type: String, default: '' },
    specification: { type: String, default: '' },
    detail: { type: String, default: '' },
  },
  { _id: false }
);

const productSchema = new mongoose.Schema(
  {
    product_id: {
      type: String,
    },
    category_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      required: true,
    },
    sub_category_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SubCategory',
      required: true,
    },
    product_type_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ProductType',
      required: true,
    },
    product_listing_type_id: {
      type: String,
      // required: true,
    },
    product_name: {
      type: String,
      required: true,
      trim: true,
    },
    sku: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
      index: true,
    },
    price: {
      type: String,
    },
    cancel_price: {
      type: String,
    },
    hsnCode: {
      type: String,
    },
    gst: {
      type: Number,
      default: 0,
    },
    description: {
      type: String,
    },
    product_main_image: {
      type: String,
    },
    category_name: {
      type: String,
    },
    sub_category_name: {
      type: String,
    },
    no: {
      type: String,
    },
    product_type_name: {
      type: String,
    },
    product_listing_type_name: {
      type: String,
    },
    vendor_id: {
      type: String,
      required: true
    },
    vendor_name: {
      type: String,
      required: true
    },
    pricing_type: {
      type: String,
      enum: ['free', 'paid'],
      default: 'free',
      index: true,
    },
    month_arr: {
      type: [monthPriceSchema],
      default: [],
    },
    images: {
      type: [imageSchema],
      default: [],
    },
    product_details: {
      type: [productDetailSchema],
      default: [],
    },
    status: {
      type: String,
      enum: ['active', 'draft', 'inactive'],
      default: 'active',
      index: true,
    },
    approval_status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
      index: true,
    },
    rejection_reason: {
      type: String,
      default: '',
    },
    expires_at: {
      type: Date,
    },
    free_listing_expires_at: {
      type: Date,
    },
    free_listing_remaining_days: {
      type: Number,
      default: 0,
    },
    is_new: {
      type: Boolean,
      default: false,
      index: true,
    },
    deposit_amount: {
      type: String,
      default: '0',
    },
    available_quantity: {
      type: Number,
      default: 1,
      min: 0,
    },
    is_out_of_stock: {
      type: Boolean,
      default: false,
      index: true,
    },
    is_visible: {
      type: Boolean,
      default: true,
      index: true,
    },
    is_priority: {
      type: Boolean,
      default: false,
      index: true,
    },
    priority_expiry: {
      type: Date,
      index: true,
    },
    is_boosted: {
      type: Boolean,
      default: false,
      index: true,
    },
    boost_expiry: {
      type: Date,
      index: true,
    },
    slug: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
      index: true,
    },
    // Shipping dimensions & weight for Shiprocket
    weight: {
      type: Number,
      default: 0.5,
      min: 0.01,
      comment: 'Weight in kg',
    },
    length: {
      type: Number,
      default: 10,
      min: 1,
      comment: 'Length in cm',
    },
    breadth: {
      type: Number,
      default: 10,
      min: 1,
      comment: 'Breadth in cm',
    },
    height: {
      type: Number,
      default: 10,
      min: 1,
      comment: 'Height in cm',
    },
    hashtags: [{
      type: String,
      trim: true,
    }],
    fashion_item_type: {
      type: String,
      trim: true,
      default: '',
    },
    gender: {
      type: String,
      enum: ['Men', 'Women', 'Girls/Women', 'Unisex', ''],
      default: '',
    },
    sizes: [{
      type: String,
      trim: true,
    }],
    custom_attributes: [{
      attribute_name: { type: String, trim: true, default: '' },
      item_type: { type: String, trim: true, default: '' },
      values: [{ type: String, trim: true }],
    }],
  },
  {
    timestamps: true,
  }
);

productSchema.plugin(toJSON);

// Helper to generate a URL-friendly slug
const generateSlug = (text) => {
  const safeText = text || '';
  return safeText
    .toString()
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '') || `product-${Date.now()}`; // Fallback to avoid empty slug
};

// Pre-save hook to convert empty strings to null for ObjectId fields and generate slug
productSchema.pre('save', async function(next) {
  if (this.product_listing_type_id === '') {
    this.product_listing_type_id = null;
  }
  if (this.category_id === '') {
    this.category_id = null;
  }
  if (this.sub_category_id === '') {
    this.sub_category_id = null;
  }
  if (this.product_type_id === '') {
    this.product_type_id = null;
  }

  // Generate unique slug
  if (this.isModified('product_name') || !this.slug) {
    let baseSlug = generateSlug(this.product_name);
    let uniqueSlug = baseSlug;
    let counter = 1;

    //use constructor to access the model
    const ProductModel = this.constructor;
    while (true) {
      const existingProduct = await ProductModel.findOne({ slug: uniqueSlug });
      if (!existingProduct || existingProduct._id.equals(this._id)) {
        break;
      }
      uniqueSlug = `${baseSlug}${counter}`;
      counter++;
    }
    this.slug = uniqueSlug;
  }

  
  if (this.product_type_name === 'Sell') {
    this.is_out_of_stock = (this.available_quantity || 0) <= 0;
  }
  
  next();
});

productSchema.pre(['findOneAndUpdate', 'updateOne', 'updateMany'], function(next) {
  const update = this.getUpdate();
  const setUpdate = update.$set || update;
  
  if (setUpdate.product_type_name || setUpdate.available_quantity) {
    const productTypeName = setUpdate.product_type_name;
    const availableQty = setUpdate.available_quantity;
    
    if (productTypeName === 'Sell' || availableQty !== undefined) {
      const finalAvailableQty = availableQty !== undefined ? Number(availableQty) : undefined;
      if (finalAvailableQty !== undefined) {
        setUpdate.is_out_of_stock = finalAvailableQty <= 0;
      }
    }
  }
  
  next();
});

const Product = mongoose.model('Product', productSchema);

module.exports = Product;
