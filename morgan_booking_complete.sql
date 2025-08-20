-- Complete Private Lesson Booking for Morgan Goldthwaite
-- Package ID: 786, User ID: 18, Classes Remaining: 1

-- Step 1: Insert the booking into bookings table
INSERT INTO bookings (
    program,
    coach,
    date,
    time,
    student,
    email,
    phone,
    lesson_cost,
    paid,
    user_id,
    student_id
) VALUES (
    'Private Lesson',                    -- program
    'Paula Carvajalino',                -- coach
    '2025-01-15',                       -- date (replace with actual Wednesday date)
    '16:00:00',                         -- time (replace with desired time)
    'Morgan Goldthwaite',               -- student name
    'morgan.goldthwaite@example.com',   -- email (replace with actual email)
    '+1234567890',                      -- phone (replace with actual phone)
    80.00,                              -- lesson_cost (adjust as needed)
    'paid',                             -- paid status
    18,                                 -- user_id (Morgan's user ID)
    NULL                                -- student_id (NULL if no separate student record)
);

-- Step 2: Insert into user_packages_dates table (this is where the class appears in user packages)
INSERT INTO user_packages_dates (
    package_id,
    selected_date,
    created_at
) VALUES (
    786,                                -- package_id (Morgan's package ID)
    '2025-01-15',                       -- selected_date (replace with actual Wednesday date)
    CURRENT_TIMESTAMP
);

-- Step 3: Update the package to decrement classes_remaining
UPDATE packages 
SET classes_remaining = classes_remaining - 1 
WHERE id = 786;

-- Step 4: Verify the booking was created
SELECT 
    b.id,
    b.program,
    b.coach,
    b.date,
    b.time,
    b.student,
    b.email,
    b.lesson_cost,
    b.paid,
    b.user_id
FROM bookings b 
WHERE b.student ILIKE '%Morgan%Goldthwaite%' 
AND b.coach = 'Paula Carvajalino'
ORDER BY b.id DESC
LIMIT 5;

-- Step 5: Verify the user_packages_dates entry was created
SELECT 
    upd.id,
    upd.package_id,
    upd.selected_date,
    upd.created_at
FROM user_packages_dates upd
WHERE upd.package_id = 786
ORDER BY upd.created_at DESC
LIMIT 5;

-- Step 6: Verify the package was updated
SELECT 
    id,
    full_name,
    program,
    total_lessons,
    classes_remaining,
    package_ending_date
FROM packages 
WHERE id = 786;
