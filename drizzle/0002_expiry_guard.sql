-- Defence in depth: even if application logic is bypassed, an expired batch
-- can never have its stock reduced by a sale. Business timezone is IST.
CREATE TRIGGER IF NOT EXISTS trg_batches_block_expired_sale
BEFORE UPDATE OF qty_on_hand_base ON batches
WHEN NEW.qty_on_hand_base < OLD.qty_on_hand_base
  AND NEW.expiry < date('now', '+330 minutes')
BEGIN
  SELECT RAISE(ABORT, 'EXPIRED_BATCH');
END;
