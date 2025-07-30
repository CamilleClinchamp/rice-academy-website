const express = require('express');
const router = express.Router();
const { pool } = require('./server'); // Use the pool exported from server.js

// POST /api/lessons - Create a new lesson with activities
router.post('/', async (req, res) => {
  const { coach_id, title, duration, skill_level, lesson_date, activities, is_recurring, recurrence_pattern, end_date } = req.body;

  // Basic validation
  if (!coach_id || !title || !duration || !skill_level || !lesson_date || !activities || !Array.isArray(activities)) {
    return res.status(400).json({ error: 'Missing required lesson data or activities must be an array.' });
  }

  if (activities.some(activity => !activity.name || !activity.duration || activity.position === undefined)) {
    return res.status(400).json({ error: 'Each activity must have a name, duration, and position.' });
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Insert into lessons table
    const lessonQuery = `
      INSERT INTO lessons (coach_id, title, duration, skill_level, lesson_date, is_recurring, recurrence_pattern, end_date)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING id, created_at;
    `;
    const lessonValues = [coach_id, title, duration, skill_level, lesson_date, is_recurring || false, recurrence_pattern || null, end_date || null];
    const lessonResult = await client.query(lessonQuery, lessonValues);
    const lessonId = lessonResult.rows[0].id;
    const lessonCreatedAt = lessonResult.rows[0].created_at;

    // Insert into lesson_activities table
    // Using a loop for activities, could be optimized with a single multi-row insert for production
    const savedActivities = [];
    for (const activity of activities) {
      const activityQuery = `
        INSERT INTO lesson_activities (lesson_id, name, description, category, color, position, duration)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING id, name, description, category, color, position, duration;
      `;
      const activityValues = [
        lessonId,
        activity.name,
        activity.description,
        activity.category,
        activity.color,
        activity.position,
        activity.duration
      ];
      const activityResult = await client.query(activityQuery, activityValues);
      savedActivities.push(activityResult.rows[0]);
    }

    await client.query('COMMIT');
    res.status(201).json({
      message: 'Lesson created successfully',
      lesson: {
        id: lessonId,
        coach_id,
        title,
        duration,
        skill_level,
        lesson_date,
        is_recurring,
        recurrence_pattern,
        end_date,
        created_at: lessonCreatedAt,
        activities: savedActivities
      }
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error creating lesson:', error);
    res.status(500).json({ error: 'Failed to create lesson', details: error.message });
  } finally {
    client.release();
  }
});

module.exports = router;
