// ---- Add Walk-In Student Endpoint ----
app.post('/api/attendance/add-walk-in', async (req, res) => {
  const { studentName, parentName, phone, email, amount, classId, programName, date } = req.body;
  
  if (!studentName || !amount || !date || !programName) {
    return res.status(400).json({ error: 'Student name, amount, date, and program name are required.' });
  }
  
  console.log(`[API /api/attendance/add-walk-in] Adding walk-in student ${studentName} to ${programName} on ${date}`);
  
  const client = await pool.connect();
  try {
    // Start transaction
    await client.query('BEGIN');
    
    // 1. Create a new user record for the walk-in student
    const createUserQuery = `
      INSERT INTO users (first_name, last_name, email, phone, username, created_at)
      VALUES ($1, $2, $3, $4, $5, NOW())
      RETURNING id
    `;
    
    // Split student name into first and last name
    const nameParts = studentName.trim().split(' ');
    const firstName = nameParts[0] || '';
    const lastName = nameParts.slice(1).join(' ') || '';
    const username = `walkin_${Date.now()}`; // Generate unique username
    
    const userResult = await client.query(createUserQuery, [
      firstName, 
      lastName, 
      email || null, 
      phone || null, 
      username
    ]);
    
    const userId = userResult.rows[0].id;
    console.log(`[API DEBUG] Created user record with ID: ${userId}`);
    
    // 2. Create a parent user record if parent name is provided
    let parentId = null;
    if (parentName && parentName.trim()) {
      const parentNameParts = parentName.trim().split(' ');
      const parentFirstName = parentNameParts[0] || '';
      const parentLastName = parentNameParts.slice(1).join(' ') || '';
      const parentUsername = `walkin_parent_${Date.now()}`; // Generate unique username
      
      const createParentQuery = `
        INSERT INTO users (first_name, last_name, email, phone, username, created_at)
        VALUES ($1, $2, $3, $4, $5, NOW())
        RETURNING id
      `;
      
      const parentResult = await client.query(createParentQuery, [
        parentFirstName,
        parentLastName,
        null, // No email for parent
        phone || null, // Use same phone if provided
        parentUsername
      ]);
      
      parentId = parentResult.rows[0].id;
      console.log(`[API DEBUG] Created parent record with ID: ${parentId}`);
    }
    
    // 3. Create student record
    const createStudentQuery = `
      INSERT INTO students (user_id, name, parent_id, relationship, created_at)
      VALUES ($1, $2, $3, $4, NOW())
      RETURNING id
    `;
    
    const studentResult = await client.query(createStudentQuery, [
      userId,
      studentName,
      parentId,
      'Child'
    ]);
    
    const studentId = studentResult.rows[0].id;
    console.log(`[API DEBUG] Created student record with ID: ${studentId}`);
    
    // 4. Create a walk-in package for the student
    const createPackageQuery = `
      INSERT INTO packages (user_id, program, total_lessons, classes_remaining, full_name, email, phone, date_of_purchase, package_ends, package_ending_date, student, student_id)
      VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW(), NOW(), $8, $9)
      RETURNING id
    `;
    
    const packageResult = await client.query(createPackageQuery, [
      userId,
      programName,
      1, // Total lessons for walk-in
      0, // No classes remaining (used up immediately)
      studentName, // full_name
      email || '', // email
      phone || '', // phone
      studentName, // student
      studentId // student_id
    ]);
    
    const packageId = packageResult.rows[0].id;
    console.log(`[API DEBUG] Created walk-in package with ID: ${packageId}`);
    
    // 5. Create attendance record for the specific date
    const createAttendanceQuery = `
      INSERT INTO user_package_dates (package_id, student_id, selected_date, created_at, coach_name, program)
      VALUES ($1, $2, $3, NOW(), $4, $5)
      RETURNING id
    `;
    
    const attendanceResult = await client.query(createAttendanceQuery, [
      packageId,
      studentId,
      date,
      'Walk-in Coach', // coach_name (placeholder)
      programName // program
    ]);
    
    const attendanceId = attendanceResult.rows[0].id;
    console.log(`[API DEBUG] Created attendance record with ID: ${attendanceId}`);
    
    // 6. Create a payment record for the walk-in
    const createPaymentQuery = `
      INSERT INTO payments (email, amount, program, user_id, currency, status, metadata)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING id
    `;
    
    const paymentResult = await client.query(createPaymentQuery, [
      email || '', // email
      amount, // amount
      programName, // program
      userId, // user_id
      'usd', // currency
      'completed', // status
      JSON.stringify({ // metadata
        payment_method: 'walk-in',
        package_id: packageId,
        student_id: studentId,
        date: date,
        type: 'walk-in'
      })
    ]);
    
    const paymentId = paymentResult.rows[0].id;
    console.log(`[API DEBUG] Created payment record with ID: ${paymentId}`);
    
    // Commit transaction
    await client.query('COMMIT');
    
    console.log(`[API /api/attendance/add-walk-in] Successfully added walk-in student ${studentName} to ${programName} class`);
    
    res.status(200).json({
      message: 'Walk-in student added successfully to class.',
      userId: userId,
      studentId: studentId,
      packageId: packageId,
      attendanceId: attendanceId,
      paymentId: paymentId,
      studentName: studentName,
      programName: programName,
      date: date,
      amount: amount
    });
    
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error adding walk-in student:', err);
    res.status(500).json({ error: 'Failed to add walk-in student due to a server error.' });
  } finally {
    client.release();
  }
});

// ---- Get Existing Students Endpoint ----
app.get('/api/users/students', async (req, res) => {
  try {
    const client = await pool.connect();
    try {
      // Query to get all students with their user, parent information, and packages
      const query = `
        SELECT 
          s.id as student_id,
          s.name,
          s.user_id,
          s.parent_id,
          s.relationship,
          u.first_name,
          u.last_name,
          u.email,
          u.phone,
          p.first_name as parent_first_name,
          p.last_name as parent_last_name,
          COALESCE(
            json_agg(
              json_build_object(
                'id', pk.id,
                'program', pk.program,
                'package', pk.package,
                'total_lessons', pk.total_lessons,
                'classes_remaining', pk.classes_remaining,
                'student_name', pk.full_name,
                'created_at', pk.created_at
              )
            ) FILTER (WHERE pk.id IS NOT NULL), 
            '[]'::json
          ) as packages
        FROM students s
        INNER JOIN users u ON s.user_id = u.id
        LEFT JOIN users p ON s.parent_id = p.id
        LEFT JOIN packages pk ON (pk.student_id = s.id OR pk.user_id = s.user_id) AND pk.deleted_at IS NULL
        WHERE s.user_id IS NOT NULL
        GROUP BY s.id, s.name, s.user_id, s.parent_id, s.relationship, u.first_name, u.last_name, u.email, u.phone, p.first_name, p.last_name
        ORDER BY s.name
      `;
      
      const result = await client.query(query);
      console.log(`[API /api/users/students] Found ${result.rows.length} students with packages`);
      
      // Debug: Log a few sample students to see the data structure
      if (result.rows.length > 0) {
        console.log('[API DEBUG] Sample student data with packages:', result.rows.slice(0, 2));
      }
      
      res.status(200).json(result.rows);
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Error fetching students:', err);
    res.status(500).json({ error: 'Failed to fetch students due to a server error.' });
  }
});

// ---- Add Existing Student to Class Endpoint ----
app.post('/api/attendance/add-existing-student', async (req, res) => {
  console.log('[API DEBUG] Received request body:', req.body);
  
  const { studentId, userId, parentId, classId, programName, date } = req.body;
  
  console.log('[API DEBUG] Extracted values:', { studentId, userId, parentId, classId, programName, date });
  
  if (!studentId || !userId || !date || !programName) {
    console.log('[API DEBUG] Missing required fields:', { 
      studentId: !!studentId, 
      userId: !!userId, 
      date: !!date, 
      programName: !!programName 
    });
    return res.status(400).json({ error: 'Student ID, user ID, date, and program name are required.' });
  }
  
  console.log(`[API /api/attendance/add-existing-student] Adding existing student ${studentId} to ${programName} on ${date}`);
  
  const client = await pool.connect();
  try {
    // Start transaction
    await client.query('BEGIN');
    
    // 1. Create a walk-in package for the existing student
    console.log('[API DEBUG] Creating package with values:', { userId, programName });
    
    const createPackageQuery = `
      INSERT INTO packages (user_id, program, total_lessons, classes_remaining, full_name, email, phone, date_of_purchase, package_ends, package_ending_date, student, student_id)
      VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW(), NOW(), $8, $9)
      RETURNING id
    `;
    
    // Use default pricing for walk-ins
    const defaultPricing = {
      'High Performance': 30,
      'Adult Clinic': 60,
      'Kids Camp': 30,
      'Red Ball': 30,
      'Private': 80
    };
    
    const amount = defaultPricing[programName] || 30;
    console.log('[API DEBUG] Calculated amount:', amount);
    
    // Get user info for the package
    const packageUserQuery = 'SELECT first_name, last_name, email, phone FROM users WHERE id = $1';
    const packageUserResult = await client.query(packageUserQuery, [userId]);
    const packageUser = packageUserResult.rows[0];
    
    const packageResult = await client.query(createPackageQuery, [
      userId,
      programName,
      1, // Total lessons for walk-in
      0, // No classes remaining (used up immediately)
      `${packageUser.first_name} ${packageUser.last_name}`, // full_name
      packageUser.email || '', // email
      packageUser.phone || '', // phone
      packageUser.first_name, // student (using first name as placeholder)
      studentId // student_id
    ]);
    
    const packageId = packageResult.rows[0].id;
    console.log(`[API DEBUG] Created walk-in package with ID: ${packageId}`);
    
    // 2. Create attendance record for the specific date
    console.log('[API DEBUG] Creating attendance record with values:', { packageId, studentId, date });
    
    const createAttendanceQuery = `
      INSERT INTO user_package_dates (package_id, student_id, selected_date, created_at, coach_name, program)
      VALUES ($1, $2, $3, NOW(), $4, $5)
      RETURNING id
    `;
    
    const attendanceResult = await client.query(createAttendanceQuery, [
      packageId,
      studentId,
      date,
      'Walk-in Coach', // coach_name (placeholder)
      programName // program
    ]);
    
    const attendanceId = attendanceResult.rows[0].id;
    console.log(`[API DEBUG] Created attendance record with ID: ${attendanceId}`);
    
    // 3. Create a payment record for the walk-in
    console.log('[API DEBUG] Creating payment record with values:', { userId, packageId, amount });
    
    const createPaymentQuery = `
      INSERT INTO payments (email, amount, program, user_id, currency, status, metadata)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING id
    `;
    
    // Get user info for the payment
    const paymentUserQuery = 'SELECT email FROM users WHERE id = $1';
    const paymentUserResult = await client.query(paymentUserQuery, [userId]);
    const paymentUser = paymentUserResult.rows[0];
    
    const paymentResult = await client.query(createPaymentQuery, [
      paymentUser.email || '', // email
      amount, // amount
      programName, // program
      userId, // user_id
      'usd', // currency
      'completed', // status
      JSON.stringify({ // metadata
        payment_method: 'walk-in',
        package_id: packageId,
        student_id: studentId,
        date: date,
        type: 'walk-in'
      })
    ]);
    
    const paymentId = paymentResult.rows[0].id;
    console.log(`[API DEBUG] Created payment record with ID: ${paymentId}`);
    
    // Commit transaction
    await client.query('COMMIT');
    
    console.log(`[API /api/attendance/add-existing-student] Successfully added existing student ${studentId} to ${programName} class`);
    
    res.status(200).json({
      message: 'Existing student added successfully to class.',
      studentId: studentId,
      userId: userId,
      packageId: packageId,
      attendanceId: attendanceId,
      paymentId: paymentId,
      programName: programName,
      date: date,
      amount: amount
    });
    
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error adding existing student to class:', err);
    console.error('Error details:', {
      message: err.message,
      stack: err.stack,
      code: err.code,
      detail: err.detail
    });
    res.status(500).json({ 
      error: 'Failed to add existing student due to a server error.',
      details: err.message 
    });
  } finally {
    client.release();
  }
});
