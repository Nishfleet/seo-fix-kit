UPDATE fix_requests SET delivered_at = NULL WHERE delivered_at = '';

UPDATE fix_requests SET in_progress_at = NULL WHERE in_progress_at = '';

UPDATE fix_requests SET due_at = NULL WHERE due_at = '';

UPDATE fix_requests SET next_update_at = NULL WHERE next_update_at = '';
