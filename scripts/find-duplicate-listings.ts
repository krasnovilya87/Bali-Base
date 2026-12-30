// Duplicates among imported listings already on the site (Telegram and site imports), by the same rule the
// parser uses for new posts: a shared contact (author, phone, @username) plus a similar text in the same
// subcategory, or the same text. Prints the groups; with --apply hides the extra copies (status "rejected",
// reason "duplicate", duplicateOf = the listing that stays). Nothing is deleted, so a copy can be restored.
//   npx tsx scripts/find-duplicate-listings.ts [--apply] [--examples=20]
import '../src/server/env';
import { adminDb } from '../src/server/firebaseAdmin';
import { groupDuplicates } from '../src/server/telegramImport/duplicates';

const COLLECTIONS = ['housing_for_rent_listing', 'transport_for_rent', 'services', 'market'];
const HIDDEN = new Set(['rejected', 'declined', 'banned']);
const apply = process.argv.includes('--apply');
const examples = Number(process.argv.find(arg => arg.startsWith('--examples='))?.split('=')[1] || 20);

const main = async () => {
  let total = 0;
  let hidden = 0;
  for (const collection of COLLECTIONS) {
    const snapshot = await adminDb.collection(collection).where('importSource', 'in', ['telegram', 'site']).get();
    const listings = snapshot.docs
      .map(doc => ({ ...doc.data(), id: doc.id }) as Record<string, any>)
      .filter(listing => !HIDDEN.has(listing.status));
    const groups = groupDuplicates(listings);
    const copies = groups.reduce((sum, group) => sum + group.copies.length, 0);
    total += copies;
    console.log(`\n${collection}: ${listings.length} imported listings, ${groups.length} groups, ${copies} extra copies`);
    for (const { keeper, copies: extra } of groups.slice(0, examples)) {
      console.log(`  keep ${keeper.id} [${keeper.status}] ${String(keeper.title).slice(0, 70)}  ${keeper.sourceUrl || ''}`);
      extra.forEach(copy => console.log(`    copy ${copy.id} [${copy.status}] ${String(copy.title).slice(0, 70)}  ${copy.sourceUrl || ''}`));
    }
    if (!apply) continue;
    for (const { keeper, copies: extra } of groups) {
      for (const copy of extra) {
        await adminDb.collection(collection).doc(copy.id).set({
          status: 'rejected',
          isApproved: false,
          rejectionReason: 'Дублирующееся объявление.',
          rejectionComment: `Дубликат ${keeper.id}`,
          duplicateOf: keeper.id,
          hiddenAsDuplicateAt: new Date().toISOString()
        }, { merge: true });
        hidden += 1;
      }
    }
  }
  console.log(`\nextra copies: ${total}${apply ? `, hidden: ${hidden}` : ' (dry run, add --apply to hide them)'}`);
};

main().then(() => process.exit(0)).catch(error => {
  console.error(error);
  process.exit(1);
});
