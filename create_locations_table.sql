-- Create locations table
CREATE TABLE IF NOT EXISTS locations (
    id SERIAL PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    address TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Insert the provided location data
INSERT INTO locations (title, address) VALUES
    ('Grapevine High School', '3223 Mustang Dr, Grapevine, TX 76051'),
    ('Colleyville Middle School', '1100 Bogart Dr, Colleyville, TX 76034'),
    ('Colleyville City Park', '5201 Bransford Rd, Colleyville, TX 76034')
ON CONFLICT (title) DO NOTHING;

-- Add a comment to document the table
COMMENT ON TABLE locations IS 'Tennis court locations for private lessons and classes';
