// API endpoint for fetching class attendance data
// Add this to your server.js or create a separate route file

const express = require('express');
const { Pool } = require('pg');

// Database connection (adjust these values according to your setup)
const pool = new Pool({
  user: 'your_username',
  host: 'localhost',
  database: 'c2_tennis_db_t0l9',
  password: 'your_password',
  port: 5432,
});

// API endpoint to get class attendance
app.post('/api/class-attendance', async (req, res) => {
  try {
    const { date, time, program, coach } = req.body;
    
    // Validate required parameters
    if (!date || !program || !coach) {
      return res.status(400).json({ 
        error: 'Missing required parameters: date, program, and coach are required' 
      });
    }

    // Query to get attendance data from user_package_dates table
    const query = `
      SELECT 
        upd.id,
        upd.package_id,
        upd.selected_date,
        upd.created_at,
        upd.coach_name,
        upd.student_id,
        upd.program,
        s.name as student_name
      FROM user_package_dates upd
      LEFT JOIN students s ON upd.student_id = s.id
      WHERE upd.selected_date = $1 
        AND upd.program = $2 
        AND upd.coach_name = $3
      ORDER BY upd.created_at DESC
    `;

    const values = [date, program, coach];
    
    const result = await pool.query(query, values);
    
    res.json(result.rows);
    
  } catch (error) {
    console.error('Error fetching class attendance:', error);
    res.status(500).json({ 
      error: 'Internal server error while fetching attendance data' 
    });
  }
});

// Alternative endpoint if you want to include time filtering
app.post('/api/class-attendance-with-time', async (req, res) => {
  try {
    const { date, time, program, coach } = req.body;
    
    // Validate required parameters
    if (!date || !program || !coach) {
      return res.status(400).json({ 
        error: 'Missing required parameters: date, program, and coach are required' 
      });
    }

    // Query to get attendance data from user_package_dates table
    // Note: Since user_package_dates doesn't have time field, we'll match by date, program, and coach
    const query = `
      SELECT 
        upd.id,
        upd.package_id,
        upd.selected_date,
        upd.created_at,
        upd.coach_name,
        upd.student_id,
        upd.program,
        s.name as student_name,
        s.email as student_email
      FROM user_package_dates upd
      LEFT JOIN students s ON upd.student_id = s.id
      WHERE upd.selected_date = $1 
        AND upd.program = $2 
        AND upd.coach_name = $3
      ORDER BY upd.created_at DESC
    `;

    const values = [date, program, coach];
    
    const result = await pool.query(query, values);
    
    res.json(result.rows);
    
  } catch (error) {
    console.error('Error fetching class attendance:', error);
    res.status(500).json({ 
      error: 'Internal server error while fetching attendance data' 
    });
  }
});

module.exports = { pool };
