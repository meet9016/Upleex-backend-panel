const httpStatus = require('http-status');
const ExcelJS = require('exceljs');
const mongoose = require('mongoose');
const {
  Product,
  ProductType,
  ProductListingType,
  ProductMonth,
  Category,
  SubCategory,
  VendorImage,
} = require('../models');
const VendorKyc = require('../models/vendor/vendorKyc.model');
const GeneralPlanPurchase = require('../models/generalPlanPurchase.model');
const {
  uploadToExternalService,
  deleteFileFromExternalService,
} = require('../utils/fileUpload');
const {
  formatCustomAttributesResponse,
  parseProductCustomAttributesInput,
} = require('../utils/customAttributes');

const colToLetter = (colNum) => {
  let letter = '';
  let n = colNum;
  while (n > 0) {
    const mod = (n - 1) % 26;
    letter = String.fromCharCode(65 + mod) + letter;
    n = Math.floor((n - 1) / 26);
  }
  return letter;
};

const normalizeHashtags = (value) => {
  const tags = Array.isArray(value) ? value : String(value || '').split(',');
  return tags
    .map((tag) => String(tag || '').trim())
    .filter(Boolean)
    .map((tag) => (tag.startsWith('#') ? tag : `#${tag}`));
};

const generateSKU = (categoryName, businessName, counter) => {
  const categoryCode = String(categoryName || 'CAT')
    .replace(/\s+/g, '')
    .substring(0, 3)
    .toUpperCase()
    .padEnd(3, 'X');
  const businessCode = String(businessName || 'VEN')
    .replace(/\s+/g, '')
    .substring(0, 3)
    .toUpperCase()
    .padEnd(3, 'X');
  const counterCode = counter.toString().padStart(3, '0');
  return `${categoryCode}-${businessCode}-${counterCode}`;
};

const getNextSKUCounter = async (vendorId) => {
  const products = await Product.find({ vendor_id: vendorId }, { sku: 1 });
  let maxCounter = 0;
  products.forEach((product) => {
    if (product.sku) {
      const skuParts = product.sku.split('-');
      if (skuParts.length === 3) {
        const counter = parseInt(skuParts[2], 10);
        if (!isNaN(counter) && counter > maxCounter) {
          maxCounter = counter;
        }
      }
    }
  });
  return maxCounter + 1;
};

const parseSpecificationsString = (raw) => {
  if (Array.isArray(raw)) {
    return raw
      .map((item) => ({
        specification_id: String(item?.specification_id || ''),
        specification: String(item?.specification || item?.key || '').trim(),
        detail: String(item?.detail || item?.value || '').trim(),
      }))
      .filter((d) => d.specification && d.detail);
  }
  const str = String(raw || '').trim();
  if (!str) return [];
  return str
    .split('|')
    .map((pair) => {
      const idx = pair.indexOf(':');
      if (idx === -1) return null;
      const specification = pair.slice(0, idx).trim();
      const detail = pair.slice(idx + 1).trim();
      if (!specification || !detail) return null;
      return { specification_id: '', specification, detail };
    })
    .filter(Boolean);
};

const downloadBulkTemplate = {
  handler: async (req, res) => {
    try {
      const [categories, subcategories, productTypes, listingTypes, months] = await Promise.all([
        Category.find({}).sort({ categories_name: 1 }),
        SubCategory.find({}).sort({ name: 1 }),
        ProductType.find({}).sort({ product_type: 1 }),
        ProductListingType.find({}).sort({ name: 1 }),
        ProductMonth.find({}).sort({ month_name: 1 }),
      ]);

      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'Upleex Vendor Panel';
      workbook.created = new Date();

      const productsSheet = workbook.addWorksheet('Products', {
        views: [{ state: 'frozen', ySplit: 1 }],
      });
      const guideSheet = workbook.addWorksheet('Reference_Guide', {
        views: [{ state: 'frozen', ySplit: 1 }],
      });
      const dropdownSheet = workbook.addWorksheet('DropdownData');
      dropdownSheet.state = 'hidden';

      const columns = [
        { header: 'Product Name *', key: 'product_name', width: 28 },
        { header: 'Category *', key: 'category_name', width: 26 },
        { header: 'Sub Category *', key: 'sub_category_name', width: 26 },
        { header: 'Listing Type *', key: 'product_type_name', width: 15 },
        { header: 'Pricing Type', key: 'pricing_type', width: 14 },
        { header: 'Billing Type (If Rent)', key: 'billing_type', width: 20 },
        { header: 'Month (If Monthly)', key: 'month_name', width: 18 },
        { header: 'Price *', key: 'price', width: 14 },
        { header: 'Cancel Price (MRP) *', key: 'cancel_price', width: 18 },
        { header: 'Deposit Amount (If Rent)', key: 'deposit_amount', width: 20 },
        { header: 'Available Qty', key: 'available_quantity', width: 15 },
        { header: 'GST (%) *', key: 'gst', width: 12 },
        { header: 'HSN Code', key: 'hsnCode', width: 15 },
        { header: 'SKU (Optional)', key: 'sku', width: 18 },
        { header: 'Attribute Item Type', key: 'attribute_item_type', width: 20 },
        { header: 'Attribute Values (Comma Separated)', key: 'attribute_values', width: 30 },
        { header: 'Is New Product', key: 'is_new', width: 15 },
        { header: 'Weight (kg)', key: 'weight', width: 13 },
        { header: 'Length (cm)', key: 'length', width: 13 },
        { header: 'Breadth (cm)', key: 'breadth', width: 13 },
        { header: 'Height (cm)', key: 'height', width: 13 },
        { header: 'Hashtags (Comma Separated)', key: 'hashtags', width: 28 },
        { header: 'Specifications (Key:Val | Key2:Val2)', key: 'specifications', width: 34 },
        { header: 'Description *', key: 'description', width: 36 },
        { header: 'Main Image URL', key: 'main_image_url', width: 34 },
        { header: 'Sub Image URLs (Comma Separated)', key: 'sub_image_urls', width: 34 },
      ];

      productsSheet.columns = columns;

      const headerRow = productsSheet.getRow(1);
      headerRow.height = 28;
      headerRow.eachCell((cell) => {
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } };
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        };
      });

      // Populate DropdownData sheet
      const catNames = categories.map((c) => c.categories_name).filter(Boolean);
      const subNames = subcategories.map((s) => s.name).filter(Boolean);
      const typeNames = productTypes.map((t) => t.product_type).filter(Boolean);
      const billingNames = listingTypes.map((l) => l.name).filter(Boolean);
      const monthNames = months.map((m) => m.month_name).filter(Boolean);
      const gstValues = ['0', '5', '12', '18', '28'];
      const pricingValues = ['free', 'paid'];
      const yesNoValues = ['No', 'Yes'];

      dropdownSheet.getRow(1).values = [
        'Categories',
        'SubCategories',
        'ListingTypes',
        'BillingTypes',
        'Months',
        'GST',
        'PricingTypes',
        'YesNo',
      ];

      const writeCol = (colIdx, list) => {
        list.forEach((val, i) => {
          dropdownSheet.getCell(i + 2, colIdx).value = val;
        });
      };

      writeCol(1, catNames);
      writeCol(2, subNames);
      writeCol(3, typeNames.length ? typeNames : ['Sell', 'Rent']);
      writeCol(4, billingNames.length ? billingNames : ['Daily', 'Monthly', 'Hourly']);
      writeCol(5, monthNames.length ? monthNames : ['1 Month', '3 Months', '6 Months', '12 Months']);
      writeCol(6, gstValues);
      writeCol(7, pricingValues);
      writeCol(8, yesNoValues);

      // Per-category subcategory columns starting at column J (10) for dependent Excel dropdowns
      const startCatCol = 10;
      const catIdToSubs = {};
      subcategories.forEach((sub) => {
        const cid = String(sub.categoryId);
        if (!catIdToSubs[cid]) catIdToSubs[cid] = [];
        catIdToSubs[cid].push(sub.name);
      });

      categories.forEach((cat, idx) => {
        const colIdx = startCatCol + idx;
        const subsForCat = catIdToSubs[String(cat._id)] || [];
        dropdownSheet.getCell(1, colIdx).value = cat.categories_name;
        dropdownSheet.getCell(2, colIdx).value = Math.max(1, subsForCat.length);
        if (subsForCat.length > 0) {
          subsForCat.forEach((subName, sIdx) => {
            dropdownSheet.getCell(sIdx + 3, colIdx).value = subName;
          });
        } else {
          dropdownSheet.getCell(3, colIdx).value = '';
        }
      });

      const lastCatColLetter = colToLetter(startCatCol + Math.max(0, categories.length - 1));
      const catRange = `=DropdownData!$A$2:$A$${Math.max(2, catNames.length + 1)}`;
      const allSubRange = `DropdownData!$B$2:$B$${Math.max(2, subNames.length + 1)}`;
      const typeRange = `=DropdownData!$C$2:$C$${Math.max(2, (typeNames.length || 2) + 1)}`;
      const billingRange = `=DropdownData!$D$2:$D$${Math.max(2, (billingNames.length || 3) + 1)}`;
      const monthRange = `=DropdownData!$E$2:$E$${Math.max(2, (monthNames.length || 4) + 1)}`;
      const gstRange = `=DropdownData!$F$2:$F$${gstValues.length + 1}`;
      const pricingRange = `=DropdownData!$G$2:$G$${pricingValues.length + 1}`;
      const yesNoRange = `=DropdownData!$H$2:$H$${yesNoValues.length + 1}`;

      // Add data validation to rows 2..201
      const maxTemplateRows = 201;
      for (let r = 2; r <= maxTemplateRows; r++) {
        productsSheet.getCell(r, 2).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [catRange],
        };

        if (categories.length > 0) {
          const dependentFormula = `=IF(B${r}="",${allSubRange},OFFSET(DropdownData!$J$3,0,MATCH(B${r},DropdownData!$J$1:$${lastCatColLetter}$1,0)-1,INDEX(DropdownData!$J$2:$${lastCatColLetter}$2,1,MATCH(B${r},DropdownData!$J$1:$${lastCatColLetter}$1,0)),1))`;
          productsSheet.getCell(r, 3).dataValidation = {
            type: 'list',
            allowBlank: true,
            formulae: [dependentFormula],
          };
        } else {
          productsSheet.getCell(r, 3).dataValidation = {
            type: 'list',
            allowBlank: true,
            formulae: [`=${allSubRange}`],
          };
        }

        productsSheet.getCell(r, 4).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [typeRange],
        };
        productsSheet.getCell(r, 5).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [pricingRange],
        };
        productsSheet.getCell(r, 6).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [billingRange],
        };
        productsSheet.getCell(r, 7).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [monthRange],
        };
        productsSheet.getCell(r, 12).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [gstRange],
        };
        productsSheet.getCell(r, 17).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [yesNoRange],
        };
      }

      // Populate Reference_Guide sheet
      guideSheet.columns = [
        { header: 'Category', key: 'category', width: 26 },
        { header: 'Sub Category', key: 'subcategory', width: 26 },
        { header: 'Default GST (%)', key: 'gst', width: 15 },
        { header: 'HSN Codes', key: 'hsn', width: 32 },
        { header: 'Configured Custom Attributes (Item Type -> Options)', key: 'attrs', width: 65 },
      ];
      const guideHeader = guideSheet.getRow(1);
      guideHeader.height = 24;
      guideHeader.eachCell((cell) => {
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      });

      const catMap = {};
      categories.forEach((c) => {
        catMap[String(c._id)] = c;
      });

      const formatAttrSummary = (attrs) => {
        const list = formatCustomAttributesResponse(attrs);
        if (!list.length) return '-';
        return list
          .map((a) => {
            if (a.mode === 'grouped' && a.item_types.length) {
              const groups = a.item_types
                .map((it) => `${it.label}: [${it.options.join(', ')}]`)
                .join(' | ');
              return `${a.name} (${groups})`;
            }
            return `${a.name}: [${a.options.join(', ')}]`;
          })
          .join(' ; ');
      };

      subcategories.forEach((sub) => {
        const cat = catMap[String(sub.categoryId)];
        const attrs =
          Array.isArray(sub.custom_attributes) && sub.custom_attributes.length > 0
            ? sub.custom_attributes
            : cat?.custom_attributes || [];
        const hsnStr = Array.isArray(sub.hsnCodes) && sub.hsnCodes.length
          ? sub.hsnCodes.map((h) => `${h.materialType ? `${h.materialType}: ` : ''}${h.code}`).join(' | ')
          : '-';

        guideSheet.addRow({
          category: cat?.categories_name || '',
          subcategory: sub.name || '',
          gst: sub.gst ?? 0,
          hsn: hsnStr,
          attrs: formatAttrSummary(attrs),
        });
      });

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="upleex-bulk-products-template.xlsx"'
      );

      await workbook.xlsx.write(res);
      res.end();
    } catch (error) {
      return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
        success: false,
        message: error.message || 'Failed to generate Excel template',
      });
    }
  },
};

const parseBulkExcel = {
  handler: async (req, res) => {
    try {
      if (!req.file || !req.file.buffer) {
        return res.status(httpStatus.BAD_REQUEST).json({
          success: false,
          message: 'Please upload an Excel (.xlsx) or CSV file',
        });
      }

      const workbook = new ExcelJS.Workbook();
      const fileName = (req.file.originalname || '').toLowerCase();
      if (fileName.endsWith('.csv')) {
        const { Readable } = require('stream');
        await workbook.csv.read(Readable.from(req.file.buffer));
      } else {
        await workbook.xlsx.load(req.file.buffer);
      }

      const sheet = workbook.getWorksheet('Products') || workbook.worksheets[0];
      if (!sheet) {
        return res.status(httpStatus.BAD_REQUEST).json({
          success: false,
          message: 'No worksheet found in uploaded file',
        });
      }

      const [categories, subcategories, productTypes, listingTypes, months] = await Promise.all([
        Category.find({}),
        SubCategory.find({}),
        ProductType.find({}),
        ProductListingType.find({}),
        ProductMonth.find({}),
      ]);

      const normalizeKey = (v) =>
        String(v || '')
          .replace(/\*+/g, '')
          .replace(/\(.*?\)/g, '')
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_');

      const headerRow = sheet.getRow(1);
      const colHeaders = {};
      headerRow.eachCell((cell, colNumber) => {
        colHeaders[colNumber] = normalizeKey(cell.value);
      });

      const catByName = {};
      categories.forEach((c) => {
        catByName[String(c.categories_name || '').trim().toLowerCase()] = c;
      });

      const subByCatAndName = {};
      const subByNameGlobal = {};
      subcategories.forEach((s) => {
        const key = `${String(s.categoryId)}::${String(s.name || '').trim().toLowerCase()}`;
        subByCatAndName[key] = s;
        subByNameGlobal[String(s.name || '').trim().toLowerCase()] = s;
      });

      const typeByName = {};
      productTypes.forEach((t) => {
        typeByName[String(t.product_type || '').trim().toLowerCase()] = t;
      });

      const billingByName = {};
      listingTypes.forEach((l) => {
        billingByName[String(l.name || '').trim().toLowerCase()] = l;
      });

      const monthByName = {};
      months.forEach((m) => {
        monthByName[String(m.month_name || '').trim().toLowerCase()] = m;
      });

      const getCellText = (cellVal) => {
        if (cellVal === null || cellVal === undefined) return '';
        if (typeof cellVal === 'object') {
          if (cellVal.text !== undefined) return String(cellVal.text).trim();
          if (cellVal.result !== undefined) return String(cellVal.result).trim();
          if (Array.isArray(cellVal.richText)) {
            return cellVal.richText.map((r) => r.text || '').join('').trim();
          }
        }
        return String(cellVal).trim();
      };

      const rows = [];
      sheet.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return;

        const rawObj = {};
        let hasAnyValue = false;
        row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
          const headerKey = colHeaders[colNumber];
          if (!headerKey) return;
          const text = getCellText(cell.value);
          if (text) hasAnyValue = true;
          rawObj[headerKey] = text;
        });

        if (!hasAnyValue) return;

        const catText = rawObj.category || rawObj.category_name || '';
        const subText = rawObj.sub_category || rawObj.sub_category_name || rawObj.subcategory || '';
        const matchedCat = catByName[catText.toLowerCase()] || null;
        const matchedSub = matchedCat
          ? subByCatAndName[`${String(matchedCat._id)}::${subText.toLowerCase()}`] || null
          : subByNameGlobal[subText.toLowerCase()] || null;

        const resolvedCat =
          matchedCat ||
          (matchedSub ? categories.find((c) => String(c._id) === String(matchedSub.categoryId)) : null);

        const typeText = (rawObj.listing_type || rawObj.product_type || '').toLowerCase();
        const matchedType = typeByName[typeText] || null;

        const billingText = (rawObj.billing_type || '').toLowerCase();
        const matchedBilling = billingByName[billingText] || null;

        const monthText = (rawObj.month || rawObj.month_name || '').toLowerCase();
        const matchedMonth = monthByName[monthText] || null;

        const attrItemType = rawObj.attribute_item_type || '';
        const attrValuesRaw = rawObj.attribute_values || '';
        const attrValues = attrValuesRaw
          ? attrValuesRaw.split(',').map((s) => s.trim()).filter(Boolean)
          : [];

        const availableAttrs = formatCustomAttributesResponse(
          matchedSub?.custom_attributes?.length
            ? matchedSub.custom_attributes
            : resolvedCat?.custom_attributes || []
        );

        let customAttributes = [];
        if (attrValues.length > 0) {
          let matchedAttrDef = null;
          if (attrItemType) {
            matchedAttrDef = availableAttrs.find(
              (a) =>
                a.mode === 'grouped' &&
                a.item_types.some((it) => it.label.toLowerCase() === attrItemType.toLowerCase())
            );
          }
          if (!matchedAttrDef && availableAttrs.length > 0) {
            matchedAttrDef = availableAttrs[0];
          }
          customAttributes = [
            {
              attribute_name: matchedAttrDef?.name || attrItemType || 'Size',
              item_type: attrItemType,
              values: attrValues,
            },
          ];
        }

        const billingNorm =
          billingText === 'daily' || billingText === 'day'
            ? 'day'
            : billingText === 'hourly'
              ? 'hourly'
              : billingText === 'monthly' || billingText === 'month'
                ? 'month'
                : '';

        const price = rawObj.price || '';
        const cancelPrice = rawObj.cancel_price || '';

        const subDefaultGst = matchedSub?.gst !== undefined ? String(matchedSub.gst) : '18';
        const subDefaultHsn =
          matchedSub?.hsnCodes && matchedSub.hsnCodes.length > 0
            ? matchedSub.hsnCodes[0].code
            : '';

        const isNewText = (rawObj.is_new_product || rawObj.is_new || '').toLowerCase();
        const isNew = ['yes', 'true', '1'].includes(isNewText);

        const pricingRaw = (rawObj.pricing_type || 'free').toLowerCase();
        const pricingType = pricingRaw === 'paid' ? 'paid' : 'free';

        const subImageUrls = rawObj.sub_image_urls
          ? rawObj.sub_image_urls.split(',').map((u) => u.trim()).filter(Boolean).slice(0, 4)
          : [];

        rows.push({
          rowNumber,
          product_name: rawObj.product_name || '',
          category_id: resolvedCat ? String(resolvedCat._id) : '',
          category_name: resolvedCat?.categories_name || catText,
          sub_category_id: matchedSub ? String(matchedSub._id) : '',
          sub_category_name: matchedSub?.name || subText,
          product_type_id: matchedType ? String(matchedType._id) : '',
          product_type_name: matchedType?.product_type || rawObj.listing_type || '',
          pricing_type: pricingType,
          billing_type: billingNorm,
          product_listing_type_id: matchedBilling ? String(matchedBilling._id) : '',
          months:
            billingNorm === 'month'
              ? [
                  {
                    month: matchedMonth ? String(matchedMonth._id) : '',
                    price: price,
                    cancelPrice: cancelPrice,
                  },
                ]
              : [],
          price: billingNorm === 'month' ? '' : price,
          cancel_price: billingNorm === 'month' ? '' : cancelPrice,
          deposit_amount: rawObj.deposit_amount || '',
          available_quantity: rawObj.available_qty || rawObj.available_quantity || '1',
          gst: rawObj.gst !== undefined && rawObj.gst !== '' ? rawObj.gst : subDefaultGst,
          hsnCode: rawObj.hsn_code || subDefaultHsn,
          sku: rawObj.sku || '',
          fashion_item_type: attrItemType,
          sizes: attrValues,
          custom_attributes: customAttributes,
          is_new: isNew,
          weight: rawObj.weight || '0.5',
          length: rawObj.length || '10',
          breadth: rawObj.breadth || '10',
          height: rawObj.height || '10',
          hashtags: rawObj.hashtags || '',
          product_details: parseSpecificationsString(rawObj.specifications),
          description: rawObj.description || '',
          main_image_url: rawObj.main_image_url || '',
          sub_image_urls: subImageUrls,
        });
      });

      return res.status(httpStatus.OK).json({
        success: true,
        totalRows: rows.length,
        data: rows,
      });
    } catch (error) {
      return res.status(httpStatus.BAD_REQUEST).json({
        success: false,
        message: error.message || 'Failed to parse Excel file',
      });
    }
  },
};

const bulkCreateProducts = {
  handler: async (req, res) => {
    try {
      const vendorId = req.user?.id || req.user?._id;
      const vendorName = req.user?.name || '';
      if (!vendorId) {
        return res.status(httpStatus.UNAUTHORIZED).json({
          success: false,
          message: 'Vendor authentication required',
        });
      }

      let items = [];
      try {
        items =
          typeof req.body.products === 'string'
            ? JSON.parse(req.body.products)
            : req.body.products;
      } catch (e) {
        return res.status(httpStatus.BAD_REQUEST).json({
          success: false,
          message: 'Invalid products payload',
        });
      }

      if (!Array.isArray(items) || items.length === 0) {
        return res.status(httpStatus.BAD_REQUEST).json({
          success: false,
          message: 'At least one product row is required',
        });
      }

      // Group uploaded files by fieldname
      const filesByField = {};
      if (Array.isArray(req.files)) {
        req.files.forEach((file) => {
          if (!filesByField[file.fieldname]) filesByField[file.fieldname] = [];
          filesByField[file.fieldname].push(file);
        });
      }

      // Preload lookup maps
      const [categories, subcategories, productTypes, listingTypes, months, vendorKyc, activePlans] =
        await Promise.all([
          Category.find({}),
          SubCategory.find({}),
          ProductType.find({}),
          ProductListingType.find({}),
          ProductMonth.find({}),
          VendorKyc.findOne({
            $or: [
              { 'ContactDetails.vendor_id': String(vendorId) },
              { vendor_id: String(vendorId) },
            ],
          }),
          GeneralPlanPurchase.find({
            vendor_id: String(vendorId),
            status: 'active',
            expire_at: { $gt: new Date() },
          }),
        ]);

      const catMap = {};
      categories.forEach((c) => {
        catMap[String(c._id)] = c;
      });
      const subMap = {};
      subcategories.forEach((s) => {
        subMap[String(s._id)] = s;
      });
      const typeMap = {};
      productTypes.forEach((t) => {
        typeMap[String(t._id)] = t;
      });
      const listingMap = {};
      const listingByName = {};
      listingTypes.forEach((l) => {
        listingMap[String(l._id)] = l;
        listingByName[String(l.name || '').toLowerCase()] = l;
      });
      const monthMap = {};
      months.forEach((m) => {
        monthMap[String(m._id)] = m;
      });

      const hasGST = !!(vendorKyc && String(vendorKyc.Identity?.gst_number || '').trim());
      const freeLimit = hasGST ? 3 : 1;
      let currentFreeCount = await Product.countDocuments({
        vendor_id: String(vendorId),
        pricing_type: 'free',
        status: { $in: ['active', 'draft'] },
      });

      let remainingGeneralQuota = activePlans.reduce(
        (acc, p) => acc + Math.max(0, (p.max_products || 0) - (p.product_ids || []).length),
        0
      );

      let nextSkuCounter = await getNextSKUCounter(String(vendorId));
      const businessName =
        vendorKyc?.Identity?.business_name || vendorKyc?.ContactDetails?.full_name || 'Vendor';

      const existingSkus = new Set(
        (await Product.find({}, { sku: 1 })).map((p) => String(p.sku || '').toLowerCase())
      );

      const results = [];
      let createdCount = 0;
      let failedCount = 0;

      for (let i = 0; i < items.length; i++) {
        const item = items[i] || {};
        try {
          const productName = String(item.product_name || '').trim();
          const categoryId = String(item.category_id || '').trim();
          const subCategoryId = String(item.sub_category_id || '').trim();
          const productTypeId = String(item.product_type_id || '').trim();

          if (!productName) throw new Error('Product name is required');
          if (!categoryId || !catMap[categoryId]) throw new Error('Valid category is required');
          if (!subCategoryId || !subMap[subCategoryId]) throw new Error('Valid sub category is required');
          if (!productTypeId || !typeMap[productTypeId]) throw new Error('Valid listing type (Sell/Rent) is required');

          const catDoc = catMap[categoryId];
          const subDoc = subMap[subCategoryId];
          const typeDoc = typeMap[productTypeId];
          const isRent = typeDoc.product_type === 'Rent';

          let listingTypeId = item.product_listing_type_id
            ? String(item.product_listing_type_id).trim()
            : '';
          if (isRent && !listingTypeId && item.billing_type) {
            const bKey =
              item.billing_type === 'day'
                ? 'daily'
                : item.billing_type === 'month'
                  ? 'monthly'
                  : item.billing_type === 'hourly'
                    ? 'hourly'
                    : String(item.billing_type).toLowerCase();
            if (listingByName[bKey]) {
              listingTypeId = String(listingByName[bKey]._id);
            }
          }

          const listingDoc = listingTypeId ? listingMap[listingTypeId] : null;
          const billingName = (listingDoc?.name || '').toLowerCase();
          const isMonthly = isRent && (billingName === 'monthly' || item.billing_type === 'month');

          let monthArr = [];
          let price = String(item.price || '').trim();
          let cancelPrice = String(item.cancel_price || '').trim();

          if (isRent) {
            if (!listingDoc && !isMonthly) {
              throw new Error('Billing type (Daily / Monthly / Hourly) is required for Rent');
            }
            if (isMonthly) {
              const rawMonths = Array.isArray(item.months) ? item.months : [];
              monthArr = rawMonths
                .map((m) => {
                  const mid = String(m.month || m.months_id || '').trim();
                  const mPrice = String(m.price || '').trim();
                  const mCancel = String(m.cancelPrice || m.cancel_price || '').trim();
                  if (!mid || !monthMap[mid] || !mPrice || !mCancel) return null;
                  return {
                    month_name: monthMap[mid].month_name,
                    price: mPrice,
                    cancel_price: mCancel,
                    months_id: mid,
                    product_months_id: mid,
                  };
                })
                .filter(Boolean);
              if (!monthArr.length) {
                throw new Error('At least one valid Month with Price & Cancel Price is required for Monthly Rent');
              }
              price = '';
              cancelPrice = '';
            } else if (!price || !cancelPrice) {
              throw new Error('Price and Cancel Price are required for Daily/Hourly Rent');
            }
          } else {
            if (!price || !cancelPrice) {
              throw new Error('Price and Cancel Price are required for Sell product');
            }
          }

          const description = String(item.description || '').trim();
          if (!description) throw new Error('Description is required');

          // Main image: uploaded file OR URL
          const mainFiles = filesByField[`main_image_${i}`] || [];
          let mainImageUrl = String(item.main_image_url || item.product_main_image || '').trim();
          if (mainFiles.length > 0) {
            mainImageUrl = await uploadToExternalService(mainFiles[0], 'product_main_images');
          }
          if (!mainImageUrl) {
            throw new Error('Main image (file upload or valid URL) is required');
          }

          // Sub images
          const subImagesList = [];
          const subFiles = filesByField[`sub_images_${i}`] || [];
          for (const f of subFiles.slice(0, 4)) {
            const url = await uploadToExternalService(f, 'product_images');
            subImagesList.push({
              product_image_id: String(Date.now() + Math.floor(Math.random() * 10000)),
              image: url,
            });
          }
          if (Array.isArray(item.sub_image_urls)) {
            item.sub_image_urls
              .map((u) => String(u || '').trim())
              .filter(Boolean)
              .slice(0, Math.max(0, 4 - subImagesList.length))
              .forEach((url) => {
                subImagesList.push({
                  product_image_id: String(Date.now() + Math.floor(Math.random() * 10000)),
                  image: url,
                });
              });
          }

          // Pricing type / free limit check
          let pricingType = String(item.pricing_type || 'free').toLowerCase();
          if (!['free', 'paid'].includes(pricingType)) pricingType = 'free';

          if (pricingType === 'free' && remainingGeneralQuota > 0) {
            pricingType = 'paid';
            remainingGeneralQuota--;
          } else if (pricingType === 'free') {
            if (currentFreeCount >= freeLimit) {
              throw new Error(
                `Free listing limit reached (${currentFreeCount}/${freeLimit}). Select "paid" pricing type for extra products.`
              );
            }
            currentFreeCount++;
          }

          // SKU handling
          let sku = String(item.sku || '').trim();
          if (sku) {
            if (existingSkus.has(sku.toLowerCase())) {
              throw new Error(`SKU "${sku}" already exists`);
            }
          } else {
            do {
              sku = generateSKU(catDoc.categories_name, businessName, nextSkuCounter++);
            } while (existingSkus.has(sku.toLowerCase()));
          }
          existingSkus.add(sku.toLowerCase());

          // Custom attributes & backward-compatible sizes
          const customAttributes = parseProductCustomAttributesInput(item.custom_attributes || []);
          let sizes = Array.isArray(item.sizes)
            ? item.sizes.map((s) => String(s || '').trim()).filter(Boolean)
            : typeof item.sizes === 'string'
              ? item.sizes.split(',').map((s) => s.trim()).filter(Boolean)
              : [];
          let fashionItemType = String(item.fashion_item_type || '').trim();

          if (customAttributes.length > 0 && sizes.length === 0) {
            sizes = customAttributes[0].values;
            if (!fashionItemType) {
              fashionItemType =
                customAttributes[0].item_type || customAttributes[0].attribute_name || '';
            }
          }

          const expiryDate = new Date();
          expiryDate.setMonth(expiryDate.getMonth() + 1);

          const availableQty =
            item.available_quantity !== undefined && item.available_quantity !== ''
              ? Number(item.available_quantity) || 0
              : 1;

          const productPayload = {
            vendor_id: String(vendorId),
            vendor_name: vendorName,
            category_id: categoryId,
            category_name: catDoc.categories_name,
            sub_category_id: subCategoryId,
            sub_category_name: subDoc.name,
            product_type_id: productTypeId,
            product_type_name: typeDoc.product_type,
            product_listing_type_id: listingTypeId || null,
            product_listing_type_name: listingDoc?.name || '',
            pricing_type: pricingType,
            product_name: productName,
            sku,
            hsnCode:
              String(item.hsnCode || '').trim() ||
              (subDoc.hsnCodes && subDoc.hsnCodes.length > 0 ? subDoc.hsnCodes[0].code : ''),
            gst:
              item.gst !== undefined && item.gst !== ''
                ? Number(item.gst)
                : subDoc.gst || 0,
            price,
            cancel_price: cancelPrice,
            month_arr: monthArr,
            deposit_amount: isRent ? String(item.deposit_amount || '0') : '0',
            available_quantity: availableQty,
            is_out_of_stock: !isRent ? availableQty <= 0 : false,
            description,
            product_details: parseSpecificationsString(item.product_details),
            product_main_image: mainImageUrl,
            images: subImagesList,
            is_new: Boolean(item.is_new),
            weight: Number(item.weight) > 0 ? Number(item.weight) : 0.5,
            length: Number(item.length) >= 1 ? Number(item.length) : 10,
            breadth: Number(item.breadth) >= 1 ? Number(item.breadth) : 10,
            height: Number(item.height) >= 1 ? Number(item.height) : 10,
            hashtags: normalizeHashtags(item.hashtags),
            fashion_item_type: fashionItemType,
            sizes,
            custom_attributes: customAttributes,
            expires_at: expiryDate,
            status: 'active',
            approval_status: 'pending',
            is_visible: true,
          };

          const created = await Product.create(productPayload);
          if (!created.product_id) {
            created.product_id = created.id;
            await created.save();
          }

          createdCount++;
          results.push({
            index: i,
            success: true,
            product_name: created.product_name,
            sku: created.sku,
            productId: String(created._id),
          });
        } catch (rowErr) {
          failedCount++;
          results.push({
            index: i,
            success: false,
            product_name: item?.product_name || `Row ${i + 1}`,
            error: rowErr.message || 'Failed to create product',
          });
        }
      }

      if (createdCount > 0) {
        try {
          const { sendAdminNotification } = require('../services/adminNotification.service');
          await sendAdminNotification(
            `Bulk Product Upload (${createdCount}) 📦`,
            `${businessName} submitted ${createdCount} product${createdCount > 1 ? 's' : ''} via bulk upload for approval.`,
            'product_request',
            { vendorId: String(vendorId), vendorName: businessName, count: createdCount }
          );
        } catch (e) {
          console.error('Admin notification error:', e);
        }
      }

      return res.status(httpStatus.OK).json({
        success: createdCount > 0,
        message:
          failedCount === 0
            ? `${createdCount} product${createdCount > 1 ? 's' : ''} uploaded successfully and submitted for approval`
            : `${createdCount} uploaded, ${failedCount} failed`,
        createdCount,
        failedCount,
        results,
      });
    } catch (error) {
      return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
        success: false,
        message: error.message || 'Bulk upload failed',
      });
    }
  },
};

const getBulkImages = {
  handler: async (req, res) => {
    try {
      const vendorId = String(req.user?.id || req.user?._id || '');
      if (!vendorId) {
        return res.status(httpStatus.UNAUTHORIZED).json({
          success: false,
          message: 'Vendor authentication required',
        });
      }

      const images = await VendorImage.find({ vendor_id: vendorId }).sort({ createdAt: -1 });
      return res.status(httpStatus.OK).json({
        success: true,
        data: images,
      });
    } catch (error) {
      return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
        success: false,
        message: error.message || 'Failed to fetch images',
      });
    }
  },
};

const uploadBulkImages = {
  handler: async (req, res) => {
    try {
      const vendorId = String(req.user?.id || req.user?._id || '');
      if (!vendorId) {
        return res.status(httpStatus.UNAUTHORIZED).json({
          success: false,
          message: 'Vendor authentication required',
        });
      }

      const files = Array.isArray(req.files) ? req.files : [];
      if (files.length === 0) {
        return res.status(httpStatus.BAD_REQUEST).json({
          success: false,
          message: 'Please select at least one image to upload',
        });
      }

      const uploaded = [];
      const errors = [];

      for (const file of files) {
        try {
          const url = await uploadToExternalService(file, 'product_images');
          const doc = await VendorImage.create({
            vendor_id: vendorId,
            file_name: file.originalname || 'image',
            image_url: url,
            size: file.size || 0,
          });
          uploaded.push(doc);
        } catch (err) {
          errors.push({
            file_name: file.originalname || 'image',
            error: err.message || 'Upload failed',
          });
        }
      }

      return res.status(httpStatus.OK).json({
        success: uploaded.length > 0,
        message:
          errors.length === 0
            ? `${uploaded.length} image${uploaded.length > 1 ? 's' : ''} uploaded successfully`
            : `${uploaded.length} uploaded, ${errors.length} failed`,
        uploadedCount: uploaded.length,
        failedCount: errors.length,
        data: uploaded,
        errors,
      });
    } catch (error) {
      return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
        success: false,
        message: error.message || 'Failed to upload images',
      });
    }
  },
};

const deleteBulkImage = {
  handler: async (req, res) => {
    try {
      const vendorId = String(req.user?.id || req.user?._id || '');
      const { id } = req.params;
      if (!vendorId) {
        return res.status(httpStatus.UNAUTHORIZED).json({
          success: false,
          message: 'Vendor authentication required',
        });
      }
      if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(httpStatus.BAD_REQUEST).json({
          success: false,
          message: 'Invalid image id',
        });
      }

      const imageDoc = await VendorImage.findOne({ _id: id, vendor_id: vendorId });
      if (!imageDoc) {
        return res.status(httpStatus.NOT_FOUND).json({
          success: false,
          message: 'Image not found',
        });
      }

      if (imageDoc.image_url) {
        await deleteFileFromExternalService(imageDoc.image_url);
      }
      await VendorImage.deleteOne({ _id: imageDoc._id });

      return res.status(httpStatus.OK).json({
        success: true,
        message: 'Image removed successfully',
      });
    } catch (error) {
      return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
        success: false,
        message: error.message || 'Failed to remove image',
      });
    }
  },
};

const bulkDeleteBulkImages = {
  handler: async (req, res) => {
    try {
      const vendorId = String(req.user?.id || req.user?._id || '');
      const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
      if (!vendorId) {
        return res.status(httpStatus.UNAUTHORIZED).json({
          success: false,
          message: 'Vendor authentication required',
        });
      }
      if (ids.length === 0) {
        return res.status(httpStatus.BAD_REQUEST).json({
          success: false,
          message: 'No image ids provided',
        });
      }

      const validIds = ids.filter((id) => mongoose.Types.ObjectId.isValid(id));
      const docs = await VendorImage.find({
        _id: { $in: validIds },
        vendor_id: vendorId,
      });

      for (const doc of docs) {
        if (doc.image_url) {
          await deleteFileFromExternalService(doc.image_url);
        }
      }

      await VendorImage.deleteMany({
        _id: { $in: docs.map((d) => d._id) },
      });

      return res.status(httpStatus.OK).json({
        success: true,
        message: `${docs.length} image${docs.length > 1 ? 's' : ''} removed successfully`,
      });
    } catch (error) {
      return res.status(httpStatus.INTERNAL_SERVER_ERROR).json({
        success: false,
        message: error.message || 'Failed to remove selected images',
      });
    }
  },
};

module.exports = {
  downloadBulkTemplate,
  parseBulkExcel,
  bulkCreateProducts,
  getBulkImages,
  uploadBulkImages,
  deleteBulkImage,
  bulkDeleteBulkImages,
};
