-- A copy of each enquiry sent from the Contact page. The guest still sends it on WhatsApp themselves
CREATE TABLE enquiries (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    type text NOT NULL CHECK (type IN ('room', 'party', 'meeting', 'other')),
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
    phone text NOT NULL CHECK (char_length(phone) BETWEEN 6 AND 30),
    email text NOT NULL DEFAULT '' CHECK (char_length(email) <= 100),
    -- The day the guest wants to come, when they gave one
    wanted_on date,
    -- The answers as [question, answer] pairs, in the same words as the WhatsApp message
    details jsonb NOT NULL DEFAULT '[]',
    message text NOT NULL DEFAULT '' CHECK (char_length(message) <= 1000),
    status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'booked', 'closed')),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX enquiries_status ON enquiries (status, id DESC);
