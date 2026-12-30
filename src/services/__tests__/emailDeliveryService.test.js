import { beforeEach, describe, expect, it, vi } from 'vitest';
const rpc = vi.fn();
vi.mock('../../lib/supabaseClient', () => ({ supabase: { rpc } }));
const { getEmailDeliveryOverview, setEmailDeliveryControl } = await import('../emailDeliveryService');

const policy = { stream: 'billing', paused: true, hourlyLimit: 100, dailyLimit: 500, updatedAt: '2026-12-30T12:00:00Z' };
describe('administration des flux e-mail', () => {
  beforeEach(() => rpc.mockReset());
  it('refuse la suspension des notifications essentielles avant tout appel', async () => {
    await expect(setEmailDeliveryControl({ ...policy, stream: 'essential' })).rejects.toThrow('essentielles');
    expect(rpc).not.toHaveBeenCalled();
  });
  it.each([{ stream: '__proto__' }, { hourlyLimit: 0 }, { hourlyLimit: 1.5 }, { dailyLimit: 20 }, { dailyLimit: Infinity }, { paused: 'false' }, { updatedAt: undefined }])('refuse un contrôle invalide %j', async patch => {
    await expect(setEmailDeliveryControl({ ...policy, ...patch })).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
  });
  it('lie le changement à la version relue sans transmettre de destinataire ni envoyer de message', async () => {
    rpc.mockResolvedValue({ data: { stream: 'billing', paused: true, hourly_limit:100, daily_limit:500, updated_at:policy.updatedAt }, error: null });
    await setEmailDeliveryControl({ ...policy, recipient: 'should-not-leak@example.invalid' });
    expect(rpc).toHaveBeenCalledExactlyOnceWith('admin_set_email_delivery_control', { p_stream:'billing', p_paused:true, p_hourly_limit:100, p_daily_limit:500, p_expected_updated_at:policy.updatedAt });
  });
  it('ne confirme pas une écriture sans accusé cohérent', async () => {
    rpc.mockResolvedValue({ data:null,error:null });
    await expect(setEmailDeliveryControl(policy)).rejects.toThrow('confirmation reçue');
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it('conserve le conflit serveur comme erreur sans rejouer la modification', async () => {
    rpc.mockResolvedValue({ data:null, error:{ message:'delivery_policy_conflict' } });
    await expect(setEmailDeliveryControl(policy)).rejects.toThrow('autre session');
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it('n’expose pas le contenu brut d’une erreur serveur', async () => {
    rpc.mockResolvedValue({ data:null, error:{ message:'internal email secret@private.invalid' } });
    await expect(getEmailDeliveryOverview()).rejects.toThrow('indisponible');
  });
  it.each([null, {}, {streams:[{stream:'essential'}],recent_events:[],alerts:[]}, {streams:[{stream:'essential'},{stream:'essential'},{stream:'news'}],recent_events:[],alerts:[]}])('ne présente pas un tableau incomplet comme sans incident', async data => {
    rpc.mockResolvedValue({ data, error:null });
    await expect(getEmailDeliveryOverview()).rejects.toThrow('incomplètes');
  });
  it('restitue les compteurs sans transformer une donnée absente en zéro', async () => {
    const data={ streams:['essential','billing','billing_reminders','news'].map(stream=>({stream,paused:false,hourly_limit:100,daily_limit:500,updated_at:policy.updatedAt})),recent_events:[],alerts:[] };
    rpc.mockResolvedValue({data,error:null});
    const result=await getEmailDeliveryOverview();
    expect(result.streams[0].sent_24h).toBeUndefined();
  });
});
