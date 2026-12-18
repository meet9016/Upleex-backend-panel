const parseJsonIfString = (raw) => {
  if (typeof raw !== 'string') return raw;
  const trimmed = raw.trim();
  if (!trimmed) return [];
  try {
    return JSON.parse(trimmed);
  } catch (error) {
    return [];
  }
};

const dedupeStrings = (arr) => {
  if (!Array.isArray(arr)) return [];
  const seen = new Set();
  const result = [];
  arr.forEach((item) => {
    const val = String(item || '').trim();
    if (val && !seen.has(val)) {
      seen.add(val);
      result.push(val);
    }
  });
  return result;
};

/**
 * Normalize category/subcategory custom attribute definitions from API input.
 * Each item: { name, mode: 'options' | 'grouped', options: string[], item_types: [{ label, options }] }
 */
const parseCustomAttributesInput = (raw) => {
  const parsed = parseJsonIfString(raw);
  if (!Array.isArray(parsed)) return [];

  return parsed
    .map((attr) => {
      const name = String(attr?.name || attr?.attribute_name || '').trim();
      if (!name) return null;

      const rawItemTypes = Array.isArray(attr?.item_types)
        ? attr.item_types
            .map((it) => {
              const label = String(it?.label || '').trim();
              const options = dedupeStrings(it?.options || []);
              if (!label && !options.length) return null;
              return { label, options };
            })
            .filter(Boolean)
        : [];

      const rawOptions = dedupeStrings(attr?.options || []);
      const mode = attr?.mode === 'grouped' || (rawItemTypes.length > 0 && !rawOptions.length)
        ? 'grouped'
        : 'options';

      if (mode === 'grouped' && !rawItemTypes.length) return null;
      if (mode === 'options' && !rawOptions.length) return null;

      return {
        name,
        mode,
        options: mode === 'options' ? rawOptions : [],
        item_types: mode === 'grouped' ? rawItemTypes : [],
      };
    })
    .filter(Boolean);
};

const formatCustomAttributesResponse = (attrs) => {
  if (!Array.isArray(attrs)) return [];
  return attrs.map((attr) => {
    const src = attr?.toObject ? attr.toObject() : attr;
    return {
      name: src?.name || '',
      mode: src?.mode === 'grouped' ? 'grouped' : 'options',
      options: Array.isArray(src?.options) ? src.options : [],
      item_types: Array.isArray(src?.item_types)
        ? src.item_types.map((it) => ({
            label: it?.label || '',
            options: Array.isArray(it?.options) ? it.options : [],
          }))
        : [],
    };
  });
};

/**
 * Normalize product selected custom attributes from product create/update payload.
 * Each item: { attribute_name, item_type, values }
 */
const parseProductCustomAttributesInput = (raw) => {
  const parsed = parseJsonIfString(raw);
  if (!Array.isArray(parsed)) return [];

  return parsed
    .map((entry) => {
      const attribute_name = String(entry?.attribute_name || entry?.name || '').trim();
      const item_type = String(entry?.item_type || '').trim();
      const values = dedupeStrings(entry?.values || []);
      if (!attribute_name && !item_type && !values.length) return null;
      return {
        attribute_name,
        item_type,
        values,
      };
    })
    .filter((entry) => entry && entry.values.length > 0);
};

module.exports = {
  parseCustomAttributesInput,
  formatCustomAttributesResponse,
  parseProductCustomAttributesInput,
};
