/**
 * Fix Script: Activate & Sync Products for 1-Year (12 Months / ₹109) Listing Plan Purchases
 *
 * Why products might not show after purchasing the ₹109 (12 months, 7 products) plan:
 * 1. Products uploaded after purchase (or not selected during purchase) were never added to `ListingPlanPurchase.product_ids`,
 *    so their `expires_at` stayed at 1 month and `getAllProducts` auto-moved them to `status: 'draft'`.
 * 2. Products in `product_ids` still have `status: 'draft'` / `'inactive'` or an expired `expires_at`.
 * 3. `approval_status` is still `'pending'` (optional `--approve-pending` flag to approve).
 * 4. `is_visible` is `false` (optional `--fix-visibility` flag to set `is_visible: true`).
 *
 * Usage:
 *   Dry-run (preview only, no DB changes):
 *     node scripts/fix109ListingPlanProducts.js
 *
 *   Apply fixes (sync `product_ids`, fill remaining slots up to max_products, set status='active' & expires_at=plan.expire_at):
 *     node scripts/fix109ListingPlanProducts.js --apply
 *
 *   Optional flags (combine with --apply):
 *     --vendor=<vendor_id>   Only process a specific vendor
 *     --fix-visibility       Also set is_visible=true on plan products that are hidden
 *     --approve-pending      Also set approval_status='approved' on pending plan products
 */

const path = require('path');
const dotenv = require('dotenv');
const mongoose = require('mongoose');

dotenv.config({ path: path.join(__dirname, '../.env') });

const Product = require('../src/models/product.model');
const ListingPlanPurchase = require('../src/models/listingPlanPurchase.model');

const APPLY_CHANGES = process.argv.includes('--apply');
const FIX_VISIBILITY = process.argv.includes('--fix-visibility');
const APPROVE_PENDING = process.argv.includes('--approve-pending');
const vendorEqArg = process.argv.find((arg) => arg.startsWith('--vendor='));
const vendorSpaceIdx = process.argv.indexOf('--vendor');
const rawVendorArg = vendorEqArg
  ? vendorEqArg.split('=')[1]
  : vendorSpaceIdx !== -1
    ? process.argv[vendorSpaceIdx + 1]
    : null;
const TARGET_VENDOR_ID = rawVendorArg ? rawVendorArg.replace(/^<|>$/g, '').trim() : null;

function computePlanExpireAt(purchase) {
  if (purchase.expire_at) {
    return new Date(purchase.expire_at);
  }
  const start = new Date(purchase.start_at || purchase.createdAt || Date.now());
  const months = Number(purchase.months) || 12;
  const totalDays = months * 30;
  const months30 = Math.floor(totalDays / 30);
  const remainingDays = totalDays % 30;
  const expire = new Date(start);
  expire.setMonth(expire.getMonth() + months30);
  expire.setDate(expire.getDate() + remainingDays);
  return expire;
}

function getVisibilityBlockers(product, planExpireAt) {
  const now = new Date();
  const reasons = [];

  if (product.status !== 'active') {
    reasons.push(`status='${product.status}' (needs 'active')`);
  }
  if (!product.expires_at || new Date(product.expires_at) <= now || new Date(product.expires_at) < planExpireAt) {
    reasons.push(`expires_at=${product.expires_at ? new Date(product.expires_at).toISOString() : 'null'}`);
  }
  if (product.approval_status !== 'approved') {
    reasons.push(`approval_status='${product.approval_status}'`);
  }
  if (product.is_visible === false) {
    reasons.push('is_visible=false');
  }

  return reasons;
}

async function run() {
  const mongoUrl = process.env.MONGODB_URL || process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!mongoUrl) {
    throw new Error('MONGODB_URL is missing in .env');
  }

  await mongoose.connect(mongoUrl);
  console.log('✅ Connected to MongoDB');
  console.log(
    `Mode: ${APPLY_CHANGES ? 'APPLY (will update database)' : 'DRY-RUN (preview only, pass --apply to save)'}`
  );
  if (TARGET_VENDOR_ID) console.log(`Target Vendor Filter: ${TARGET_VENDOR_ID}`);
  if (FIX_VISIBILITY) console.log('Flag enabled: --fix-visibility');
  if (APPROVE_PENDING) console.log('Flag enabled: --approve-pending');
  console.log('='.repeat(80));

  const now = new Date();

  const purchaseFilter = {
    $or: [
      { amount: 109 },
      { months: 12, plan_type: 'premium' },
      { months: 12, max_products: 7 },
    ],
  };

  if (TARGET_VENDOR_ID) {
    purchaseFilter.vendor_id = mongoose.Types.ObjectId.isValid(TARGET_VENDOR_ID)
      ? new mongoose.Types.ObjectId(TARGET_VENDOR_ID)
      : TARGET_VENDOR_ID;
  }

  const purchases = await ListingPlanPurchase.find(purchaseFilter).sort({ createdAt: -1 });
  console.log(`Found ${purchases.length} ₹109 / 12-month listing plan purchase(s)\n`);

  const stats = {
    activePlans: 0,
    expiredPlans: 0,
    productsSynced: 0,
    slotsFilled: 0,
    visibilityFixed: 0,
    pendingApproved: 0,
    stillNeedsAdminApproval: 0,
    stillHiddenByVendor: 0,
    rejectedSkipped: 0,
    alreadyHealthy: 0,
    unassignedDraftLeftOver: 0,
  };

  // Track newly assigned IDs per vendor in-memory so dry-run also respects multiple plans per vendor
  const vendorInMemoryAssigned = new Map();

  for (const purchase of purchases) {
    const vendorIdStr = String(purchase.vendor_id);
    const planExpireAt = computePlanExpireAt(purchase);

    if (planExpireAt <= now) {
      stats.expiredPlans++;
      console.log(`⏭️  Plan ${purchase._id} | Vendor: ${vendorIdStr} | EXPIRED at ${planExpireAt.toISOString()}`);
      continue;
    }

    stats.activePlans++;
    const maxProducts = purchase.is_unlimited ? Infinity : Number(purchase.max_products) || 7;

    console.log(`\n📋 Plan ID: ${purchase._id} | Vendor: ${vendorIdStr}`);
    console.log(
      `   Plan: ${purchase.plan_type} | Amount: ₹${purchase.amount} | Months: ${purchase.months} | Max Products: ${
        purchase.is_unlimited ? 'Unlimited' : maxProducts
      }`
    );
    console.log(`   Valid Until: ${planExpireAt.toISOString()}`);

    // Fetch all non-rejected products for this vendor
    // Priority order when filling free plan slots: approved first, then active, then draft (newest first)
    const vendorProducts = await Product.find({
      vendor_id: vendorIdStr,
      approval_status: { $ne: 'rejected' },
    }).sort({ createdAt: -1 });

    const productById = new Map(vendorProducts.map((p) => [String(p._id), p]));

    // Keep valid existing product_ids in this purchase
    const existingAssignedIds = (purchase.product_ids || [])
      .map((id) => String(id))
      .filter((id, idx, arr) => arr.indexOf(id) === idx && productById.has(id));

    const assignedSet = new Set(existingAssignedIds);

    // Candidate products not yet assigned to this plan:
    // Prioritize: approved first -> draft/expired (not showing) BEFORE already-active -> newest first
    const unassignedCandidates = vendorProducts
      .filter((p) => !assignedSet.has(String(p._id)))
      .filter((p) => p.status !== 'inactive')
      .sort((a, b) => {
        const aApproved = a.approval_status === 'approved' ? 0 : 1;
        const bApproved = b.approval_status === 'approved' ? 0 : 1;
        if (aApproved !== bApproved) return aApproved - bApproved;
        const aNeedsFix = a.status === 'draft' || !a.expires_at || new Date(a.expires_at) <= now ? 0 : 1;
        const bNeedsFix = b.status === 'draft' || !b.expires_at || new Date(b.expires_at) <= now ? 0 : 1;
        if (aNeedsFix !== bNeedsFix) return aNeedsFix - bNeedsFix;
        return new Date(b.createdAt) - new Date(a.createdAt);
      });

    // Also ensure we don't double-assign a product already covered by another active listing plan
    const otherActivePlans = await ListingPlanPurchase.find({
      _id: { $ne: purchase._id },
      vendor_id: purchase.vendor_id,
      expire_at: { $gt: now },
    }).select('product_ids');

    const coveredElsewhere = new Set([
      ...otherActivePlans.flatMap((p) => (p.product_ids || []).map((id) => String(id))),
      ...(vendorInMemoryAssigned.get(vendorIdStr) || []),
    ]);

    const newlyAssignedIds = [];
    for (const candidate of unassignedCandidates) {
      if (assignedSet.size >= maxProducts) break;
      const cid = String(candidate._id);
      if (coveredElsewhere.has(cid)) continue;

      assignedSet.add(cid);
      newlyAssignedIds.push(cid);
    }

    if (!vendorInMemoryAssigned.has(vendorIdStr)) {
      vendorInMemoryAssigned.set(vendorIdStr, new Set());
    }
    const vendorMemSet = vendorInMemoryAssigned.get(vendorIdStr);
    assignedSet.forEach((id) => vendorMemSet.add(id));

    const remainingDraftOverflow = unassignedCandidates.filter(
      (p) => !assignedSet.has(String(p._id)) && !coveredElsewhere.has(String(p._id)) && p.status === 'draft'
    );
    if (remainingDraftOverflow.length > 0) {
      stats.unassignedDraftLeftOver += remainingDraftOverflow.length;
      console.log(
        `   ⚠️  ${remainingDraftOverflow.length} draft product(s) could not fit because plan limit (${maxProducts}) is full:`
      );
      remainingDraftOverflow.forEach((p) => {
        console.log(`      - ${p.product_name} (${p._id}) [status=${p.status}, approval=${p.approval_status}]`);
      });
    }

    if (newlyAssignedIds.length > 0) {
      console.log(`   ➕ Assigning ${newlyAssignedIds.length} unassigned product(s) to remaining plan slot(s):`);
      if (APPLY_CHANGES) {
        purchase.product_ids = Array.from(assignedSet).map((id) => new mongoose.Types.ObjectId(id));
        if (!purchase.expire_at) purchase.expire_at = planExpireAt;
        await purchase.save();
      }
      stats.slotsFilled += newlyAssignedIds.length;
    }

    const finalAssignedIds = Array.from(assignedSet);
    if (finalAssignedIds.length === 0) {
      console.log('   ⚠️  No active/draft products found for this vendor.');
      continue;
    }

    for (const pid of finalAssignedIds) {
      const product = productById.get(pid);
      if (!product) continue;

      if (product.approval_status === 'rejected') {
        stats.rejectedSkipped++;
        console.log(`   ❌ [REJECTED] ${product.product_name} (${pid}) — skipped`);
        continue;
      }

      const blockers = getVisibilityBlockers(product, planExpireAt);
      const isNewlyAssigned = newlyAssignedIds.includes(pid);

      if (blockers.length === 0 && !isNewlyAssigned) {
        stats.alreadyHealthy++;
        console.log(`   ✅ [OK] ${product.product_name} (${pid}) — already active & visible`);
        continue;
      }

      const updateSet = {};
      if (product.status !== 'active') {
        updateSet.status = 'active';
      }
      if (!product.expires_at || new Date(product.expires_at) < planExpireAt) {
        updateSet.expires_at = planExpireAt;
      }
      if (FIX_VISIBILITY && product.is_visible === false) {
        updateSet.is_visible = true;
        stats.visibilityFixed++;
      } else if (product.is_visible === false) {
        stats.stillHiddenByVendor++;
      }

      if (APPROVE_PENDING && product.approval_status === 'pending') {
        updateSet.approval_status = 'approved';
        updateSet.rejection_reason = '';
        stats.pendingApproved++;
      } else if (product.approval_status === 'pending') {
        stats.stillNeedsAdminApproval++;
      }

      const actionLabel = isNewlyAssigned ? 'SLOT ASSIGNED + SYNCED' : 'SYNCED';
      console.log(
        `   🔧 [${actionLabel}] ${product.product_name} (${pid}) | Issues: ${
          blockers.length ? blockers.join(', ') : 'was unassigned'
        }`
      );
      if (Object.keys(updateSet).length > 0) {
        console.log(`      -> Update: ${JSON.stringify(updateSet)}`);
        if (APPLY_CHANGES) {
          await Product.updateOne({ _id: product._id }, { $set: updateSet });
        }
        stats.productsSynced++;
      }
    }
  }

  console.log('\n' + '='.repeat(80));
  console.log('📊 SUMMARY');
  console.log('='.repeat(80));
  console.log(`Active ₹109 / 12-month plans checked : ${stats.activePlans}`);
  console.log(`Expired plans skipped                : ${stats.expiredPlans}`);
  console.log(`Products already healthy             : ${stats.alreadyHealthy}`);
  console.log(`Unassigned products added to slots   : ${stats.slotsFilled}`);
  console.log(`Products updated (status/expires_at) : ${stats.productsSynced}`);
  if (FIX_VISIBILITY) {
    console.log(`Hidden products made visible         : ${stats.visibilityFixed}`);
  } else if (stats.stillHiddenByVendor > 0) {
    console.log(`⚠️  Products still with is_visible=false (pass --fix-visibility to unhide): ${stats.stillHiddenByVendor}`);
  }
  if (APPROVE_PENDING) {
    console.log(`Pending products approved            : ${stats.pendingApproved}`);
  } else if (stats.stillNeedsAdminApproval > 0) {
    console.log(`⚠️  Products still approval_status='pending' (pass --approve-pending or approve in admin): ${stats.stillNeedsAdminApproval}`);
  }
  if (stats.rejectedSkipped > 0) {
    console.log(`Rejected products skipped            : ${stats.rejectedSkipped}`);
  }
  if (stats.unassignedDraftLeftOver > 0) {
    console.log(`⚠️  Extra draft products beyond 7-slot limit: ${stats.unassignedDraftLeftOver}`);
  }

  if (!APPLY_CHANGES) {
    console.log('\nℹ️  Dry-run complete. No changes were written. Run with --apply to apply fixes.');
  } else {
    console.log('\n✅ Changes applied successfully.');
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ Script error:', err);
    process.exit(1);
  });
