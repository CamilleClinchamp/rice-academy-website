-- Create private_credit_requests table
CREATE TABLE IF NOT EXISTS private_credit_requests (
    id SERIAL PRIMARY KEY,
    student_id INTEGER REFERENCES students(id),
    package_id INTEGER REFERENCES packages(id),
    coach VARCHAR(255) NOT NULL,
    preferred_date DATE NOT NULL,
    preferred_time VARCHAR(50) NOT NULL,
    location VARCHAR(500) NOT NULL,
    duration DECIMAL(3,1) NOT NULL DEFAULT 1.0 CHECK (duration IN (0.5, 1.0, 1.5, 2.0)),
    special_requirements TEXT,
    status VARCHAR(50) DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'completed')),
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
);

-- Create index for better performance
CREATE INDEX IF NOT EXISTS idx_private_credit_requests_student_id ON private_credit_requests(student_id);
CREATE INDEX IF NOT EXISTS idx_private_credit_requests_package_id ON private_credit_requests(package_id);
CREATE INDEX IF NOT EXISTS idx_private_credit_requests_status ON private_credit_requests(status);
CREATE INDEX IF NOT EXISTS idx_private_credit_requests_created_at ON private_credit_requests(created_at);

-- Add trigger to update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

CREATE TRIGGER update_private_credit_requests_updated_at 
    BEFORE UPDATE ON private_credit_requests 
    FOR EACH ROW 
    EXECUTE FUNCTION update_updated_at_column();
