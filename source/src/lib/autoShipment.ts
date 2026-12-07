import { supabase } from './supabase';

// "New shipment" choice in the shipment pickers: the number is given by the system (same numbering as Shipping → New shipment).
export const NEW_SHIPMENT = '__new__';

/** Make a shipment with the next automatic number (LCL by default) and return its number. */
export async function createAutoShipment(): Promise<string> {
  const { data: u } = await supabase.auth.getUser();
  if (!u?.user) throw new Error('Not signed in');
  const { data: no, error: e1 } = await supabase.rpc('next_shipment_no', { p_mode: 'LCL' });
  if (e1 || !no) throw new Error('Could not get the next shipment number' + (e1 ? ': ' + e1.message : ''));
  const { error } = await supabase.from('shipments').insert({
    user_id: u.user.id, shipment_no: no as string, mode: 'LCL', forwarder: '', default_basis: 'CBM',
    rate_cbm: 0, rate_kg: 0, rate_pcs: 0, eta: null, status: 'Booked', actual_charges: 0, notes: '',
  });
  if (error) throw new Error('Could not create the shipment: ' + error.message);
  return no as string;
}

/** Turn a picker value into a shipment number, creating the shipment when "new" was chosen. '' stays ''. */
export async function resolveShipmentChoice(choice: string): Promise<string> {
  return choice === NEW_SHIPMENT ? createAutoShipment() : choice.trim();
}

/** Put bills in a shipment; the number flows down to their PL Input rows and packing lines (same as Shipping does). */
export async function setBillsShipment(billIds: string[], batch: string): Promise<void> {
  if (!billIds.length) return;
  const r1 = await supabase.from('purchase_bills').update({ batch_number: batch }).in('id', billIds);
  if (r1.error) throw new Error(r1.error.message);
  const { data: pls, error: e2 } = await supabase.from('pl_input').select('id').in('purchase_bill_id', billIds);
  if (e2) throw new Error(e2.message);
  const plIds = (pls || []).map((p: { id: string }) => p.id);
  if (plIds.length) {
    const r3 = await supabase.from('pl_input').update({ batch_number: batch }).in('id', plIds);
    if (r3.error) throw new Error(r3.error.message);
    const r4 = await supabase.from('packing_list_items').update({ batch_number: batch }).in('pl_input_id', plIds);
    if (r4.error) throw new Error(r4.error.message);
  }
}
