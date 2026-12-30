// Imported rent listings whose price is a phone number of their own post (for example
// 62,881,038,642,358 Rp from "+62 881 038 642 358"), saved before the parser checked for it.
// Prints them; with --apply hides them (status "rejected", reason "phone_as_price"). Nothing is deleted,
// so a listing can be restored by setting its status back.
//   npx tsx scripts/hide-phone-price-listings.ts [--apply]
import '../src/server/env';
import { adminDb } from '../src/server/firebaseAdmin';
import { isPhoneNumberPrice, phoneDigitForms } from '../src/server/telegramImport/extract';

const COLLECTIONS = ['transport_for_rent', 'housing_for_rent_listing'];
const HIDDEN = new Set(['rejected', 'declined', 'banned']);
const PRICE_FIELDS = ['pricePerDay', 'pricePerMonth', 'listingDepositAmount'];
const apply = process.argv.includes('--apply');

const main = async () => {
  let found = 0;
  let hidden = 0;
  for (const collection of COLLECTIONS) {
    const snapshot = await adminDb.collection(collection).where('importSource', 'in', ['telegram', 'site']).get();
    for (const doc of snapshot.docs) {
      const listing = doc.data() as Record<string, any>;
      if (HIDDEN.has(listing.status)) continue;
      const phoneForms = phoneDigitForms({ phones: listing.contacts?.phones || [] });
      const fields = PRICE_FIELDS.filter(field => isPhoneNumberPrice(listing[field], phoneForms));
      if (!fields.length) continue;
      found += 1;
      console.log(`${collection}/${doc.id} [${listing.status}] ${String(listing.title || '').slice(0, 60)}  `
        + fields.map(field => `${field}=${listing[field]}`).join(' '));
      if (!apply) continue;
      await doc.ref.set({
        status: 'rejected',
        isApproved: false,
        rejectionReason: 'Вместо цены указан номер телефона.',
        rejectionComment: 'phone_as_price',
        hiddenAsPhonePriceAt: new Date().toISOString()
      }, { merge: true });
      hidden += 1;
    }
  }
  console.log(`\nlistings with a phone number as price: ${found}${apply ? `, hidden: ${hidden}` : ' (dry run, add --apply to hide them)'}`);
};

main().then(() => process.exit(0)).catch(error => {
  console.error(error);
  process.exit(1);
});
