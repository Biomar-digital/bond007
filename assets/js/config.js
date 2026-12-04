/*
 * Public configuration. These two values are SAFE to publish:
 * the publishable/anon key can only do what the database's Row Level
 * Security policies and granted functions allow (submit nominations,
 * check whether nominations are open). It cannot read any results.
 *
 * NEVER put the service_role / secret key or any admin password here.
 */
window.BOND_CONFIG = {
  supabaseUrl: "https://pnplbiwmhkttcybaroti.supabase.co",
  supabaseKey: "sb_publishable_p_QWlsdQXb4kaws2k54Nzw_vRfgclSY"
};
