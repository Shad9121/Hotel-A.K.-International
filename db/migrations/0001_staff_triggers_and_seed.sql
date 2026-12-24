-- Rules the database enforces by itself, and the starting roles, permissions and departments.
-- The roles and departments are only a starting point: they can be changed from the admin panel.

-- Keeps updated_at current on every change
CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END $$;

CREATE TRIGGER staff_users_set_updated_at BEFORE UPDATE ON staff_users
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER departments_set_updated_at BEFORE UPDATE ON departments
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The activity diary can only grow: no row can be changed or removed
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '% rows can never be changed or deleted', TG_TABLE_NAME USING ERRCODE = 'AK002';
END $$;

CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER audit_logs_no_truncate BEFORE TRUNCATE ON audit_logs
    FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();

INSERT INTO roles (code, name, description, is_system) VALUES
    ('super_admin', 'Super Admin', 'Full control', true),
    ('manager', 'Manager', 'Runs daily operations and sees reports', true),
    ('receptionist', 'Receptionist', 'Bookings, check-in, checkout and payments', true),
    ('restaurant', 'Restaurant Staff', 'Food orders and item availability', true),
    ('content_manager', 'Content Manager', 'Website content, gallery, blog and offers', true),
    ('housekeeping', 'Housekeeping Staff', 'Room cleaning status', true);

INSERT INTO permissions (code, description) VALUES
    ('dashboard.view', 'See the dashboard'),
    ('reports.view', 'See revenue and reports'),
    ('bookings.view', 'See bookings'),
    ('bookings.manage', 'Create and change bookings'),
    ('bookings.cancel', 'Cancel bookings and decide cancellation requests'),
    ('frontdesk.checkin', 'Check guests in'),
    ('frontdesk.checkout', 'Check guests out'),
    ('frontdesk.assign_room', 'Assign and move rooms'),
    ('guests.view', 'See guest details'),
    ('guests.manage', 'Change guest details'),
    ('guests.anonymise', 'Erase a guest''s personal details for good'),
    ('payments.view', 'See payments'),
    ('payments.record', 'Record payments and extra charges'),
    ('payments.refund', 'Refund money'),
    ('invoices.issue', 'Issue invoices'),
    ('rooms.view', 'See rooms'),
    ('rooms.manage', 'Change room types, rooms and repair blocks'),
    ('rates.manage', 'Change prices, taxes and cancellation rules'),
    ('housekeeping.update', 'Change cleaning status'),
    ('orders.view', 'See food orders'),
    ('orders.update', 'Move food orders forward or cancel them'),
    ('orders.create', 'Place an order for a guest'),
    ('menu.manage', 'Change menu items and prices'),
    ('menu.availability', 'Mark dishes available or sold out'),
    ('content.manage', 'Change website content and images'),
    ('enquiries.view', 'See enquiries'),
    ('enquiries.manage', 'Follow up enquiries'),
    ('settings.manage', 'Change hotel settings'),
    ('staff.view', 'See staff accounts'),
    ('staff.manage', 'Add, disable and reset staff accounts'),
    ('roles.manage', 'Change what each role may do'),
    ('audit.view', 'Read the activity diary');

-- Super Admin gets everything
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p WHERE r.code = 'super_admin';

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = ANY (ARRAY[
    'dashboard.view','reports.view','bookings.view','bookings.manage','bookings.cancel','frontdesk.checkin',
    'frontdesk.checkout','frontdesk.assign_room','guests.view','guests.manage','payments.view','payments.record',
    'payments.refund','invoices.issue','rooms.view','rooms.manage','rates.manage','housekeeping.update',
    'orders.view','orders.update','orders.create','menu.manage','menu.availability','content.manage',
    'enquiries.view','enquiries.manage','staff.view','audit.view'])
WHERE r.code = 'manager';

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = ANY (ARRAY[
    'dashboard.view','bookings.view','bookings.manage','bookings.cancel','frontdesk.checkin','frontdesk.checkout',
    'frontdesk.assign_room','guests.view','guests.manage','payments.view','payments.record','invoices.issue',
    'rooms.view','housekeeping.update','orders.view','orders.create','enquiries.view','enquiries.manage'])
WHERE r.code = 'receptionist';

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = ANY (ARRAY[
    'orders.view','orders.update','orders.create','menu.availability'])
WHERE r.code = 'restaurant';

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = ANY (ARRAY['content.manage'])
WHERE r.code = 'content_manager';

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = ANY (ARRAY[
    'dashboard.view','rooms.view','housekeeping.update'])
WHERE r.code = 'housekeeping';

INSERT INTO departments (name) VALUES
    ('Management'), ('Front Office'), ('Housekeeping'), ('Food and Beverage'), ('Maintenance');
