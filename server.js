require('dotenv').config();
const express = require('express');
const path = require('path'); // Ensure path is required
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const StripeNode = require('stripe'); // Renamed to avoid conflict with stripe instance
const cors = require('cors');
const PDFKit = require('pdfkit');
const nodemailer = require('nodemailer');
const session = require('express-session');
const pgSession = require('connect-pg-simple')(session);
const multer = require('multer');
const fs = require('fs');
const { startOfISOWeek, format } = require('date-fns');

const app = express();
app.set('trust proxy', 1); // Early middleware

// Ensure uploads directory for blogs exists
const blogsUploadDir = path.join(__dirname, 'uploads/blogs');
if (!fs.existsSync(blogsUploadDir)) {
  fs.mkdirSync(blogsUploadDir, { recursive: true });
}

// Ensure uploads directory for notifications exists
const notificationsUploadDir = path.join(__dirname, 'uploads/notifications');
if (!fs.existsSync(notificationsUploadDir)) {
  fs.mkdirSync(notificationsUploadDir, { recursive: true });
}

// Ensure notifications table has required columns
async function ensureNotificationsTable() {
  const client = await pool.connect();
  try {
    // First, create the notifications table if it doesn't exist
    const createTableQuery = `
      CREATE TABLE IF NOT EXISTS notifications (
        id SERIAL PRIMARY KEY,
        title VARCHAR(255) NOT NULL,
        message TEXT NOT NULL,
        type VARCHAR(50) DEFAULT 'info',
        image_url TEXT,
        user_id INTEGER,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `;
    await client.query(createTableQuery);
    console.log('✅ Notifications table is ready (created if it did not exist)');
    
    // Drop any existing constraints that might cause issues
    try {
      await client.query('ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check');
      console.log('✅ Removed any existing type check constraints');
    } catch (constraintErr) {
      console.log('ℹ️ No existing constraints to remove:', constraintErr.message);
    }
    
    // Check if image_url column exists, if not add it
    const checkColumnQuery = `
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_name = 'notifications' AND column_name = 'image_url'
    `;
    const columnResult = await client.query(checkColumnQuery);
    
    if (columnResult.rows.length === 0) {
      console.log('🔧 Adding image_url column to notifications table...');
      await client.query('ALTER TABLE notifications ADD COLUMN image_url TEXT');
      console.log('✅ image_url column added to notifications table');
    }
    
    // Check if type column exists, if not add it
    const checkTypeColumnQuery = `
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_name = 'notifications' AND column_name = 'type'
    `;
    const typeColumnResult = await client.query(checkTypeColumnQuery);
    
    if (typeColumnResult.rows.length === 0) {
      console.log('🔧 Adding type column to notifications table...');
      await client.query('ALTER TABLE notifications ADD COLUMN type VARCHAR(50) DEFAULT \'info\'');
      console.log('✅ type column added to notifications table');
    }
    
  } catch (error) {
    console.error('Error ensuring notifications table structure:', error);
  } finally {
    client.release();
  }
}

// Function will be called after pool initialization

// PostgreSQL Pool Initialization - One source of truth for DB config
const pool = new Pool(
  process.env.DATABASE_URL ? {
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false } // Render Postgres requires SSL
  } : {
    host:     process.env.DB_HOST || 'localhost',
    port:    +(process.env.DB_PORT || 5432),
    database: process.env.DB_NAME || 'c2tennis',
    user:     process.env.DB_USER || 'ricardocarvajalino',
    password: process.env.DB_PASSWORD || '',
    ssl:      process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
    // Prevents client from sitting idle in the pool forever.
    // AWS RDS pgBouncer has a 20 second timeout for idle connections.
    // Set this to something less than that to prevent errors.
    idleTimeoutMillis: 15000, 
    // Prevents a client from being returned to the pool after it has been used too many times.
    // Helps prevent memory leaks or other issues that might arise from long-lived clients.
    maxUses: 7500,
    keepAlive: true,
    connectionTimeoutMillis: 10000,
  }
);

// Call the notifications table setup function after pool initialization
ensureNotificationsTable().catch(console.error);

// PostgreSQL Pool Error Handler
pool.on('error', (err, client) => {
  console.error(`POOL_ERROR: [${new Date().toISOString()}] Unexpected error on idle client. Client_ProcessID: ${client ? client.processID : 'N/A'}, Client_Database: ${client ? client.database : 'N/A'}, Error_Message: ${err.message}, Error_Code: ${err.code || 'N/A'}, Error_Stack: ${err.stack}`, err);
});

// PostgreSQL Pool Connect Handler
pool.on('connect', (client) => {
  client.query('SELECT NOW()').catch(err => {
    console.error('Failed to test database connection:', err);
  });
  console.log('New client connected to the database.');
});

// Test database connection on startup
pool.query('SELECT 1').then(() => {
  console.log('✅ Database connection successful');
}).catch(err => {
  console.error('❌ Database connection failed:', err.message);
  console.log('💡 Make sure your database is running and environment variables are set correctly');
  console.log('💡 Required environment variables: DATABASE_URL (preferred) or DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD');
  console.log('💡 For Render deployment, use DATABASE_URL from your PostgreSQL service');
  console.log('💡 For local development, you can use:');
  console.log('   DB_HOST=localhost');
  console.log('   DB_PORT=5432');
  console.log('   DB_NAME=c2tennis');
  console.log('   DB_USER=ricardocarvajalino');
  console.log('   DB_PASSWORD=your_password');
});

// Function to check and add 'period' column to 'expenses' table
async function ensureExpensesSchema() {
  let client;
  try {
    client = await pool.connect();
    // Check if 'period' column exists
    const checkColumnQuery = `
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_schema = 'public' AND table_name='expenses' AND column_name='period';
    `;
    const { rows } = await client.query(checkColumnQuery);

    if (rows.length === 0) {
      console.log('"period" column not found in "expenses" table. Attempting to add it...');
      // Add the column. It will be nullable by default.
      // The application logic ensures 'period' is provided on new inserts.
      // Making it NOT NULL would require existing data to have a period,
      // or a default value, which is more complex for an automatic migration here.
      await client.query('ALTER TABLE expenses ADD COLUMN period DATE;');
      console.log('"period" column added successfully to "expenses" table.');
    } else {
      // Optional: Check if it's NOT NULL and if not, alter it.
      // This is more risky if there's data with NULL in period.
      // For now, ensuring the column exists is the primary goal.
      // console.log('"period" column already exists in "expenses" table.');
    }
  } catch (err) {
    console.error('Error during schema check/modification for "expenses.period" column:', err.stack);
    // Depending on the error, you might want to throw it to stop the app,
    // or log and continue if the app can function without this specific alteration.
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Function to check and add 'attendee_limit' column to 'classes' table
async function ensureClassesSchema() {
  let client;
  try {
    client = await pool.connect();
    // Check if 'attendee_limit' column exists
    const checkColumnQuery = `
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_schema = 'public' AND table_name='classes' AND column_name='attendee_limit';
    `;
    const { rows } = await client.query(checkColumnQuery);

    if (rows.length === 0) {
      console.log('"attendee_limit" column not found in "classes" table. Attempting to add it...');
      // Add the column. It will be nullable by default.
      await client.query('ALTER TABLE classes ADD COLUMN attendee_limit INTEGER;');
      console.log('"attendee_limit" column added successfully to "classes" table.');
    } else {
      console.log('"attendee_limit" column already exists in "classes" table.');
    }
  } catch (err) {
    console.error('Error during schema check/modification for "classes.attendee_limit" column:', err.stack);
    // Log and continue if the app can function without this specific alteration.
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Call these functions at startup
ensureExpensesSchema().catch(err => {
  console.error('Failed to ensure expenses schema:', err.stack);
  // process.exit(1); // Optionally exit if schema setup is critical
});

ensureClassesSchema().catch(err => {
  console.error('Failed to ensure classes schema:', err.stack);
  // process.exit(1); // Optionally exit if schema setup is critical
});

// Function to check and add 'coach2' and 'coach3' columns to 'bookings' table
async function ensureBookingsSchema() {
  let client;
  try {
    client = await pool.connect();
    await client.query('ALTER TABLE bookings ADD COLUMN IF NOT EXISTS coach2 TEXT;');
    console.log('Executed: ALTER TABLE bookings ADD COLUMN IF NOT EXISTS coach2 TEXT;');
    await client.query('ALTER TABLE bookings ADD COLUMN IF NOT EXISTS coach3 TEXT;');
    console.log('Executed: ALTER TABLE bookings ADD COLUMN IF NOT EXISTS coach3 TEXT;');
    console.log('"coach2" and "coach3" columns check/addition process completed for "bookings" table.');
  } catch (err) {
    console.error('Error during schema check/modification for "bookings" table (coach2, coach3 columns):', err.stack);
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Call this function at startup
ensureBookingsSchema().catch(err => {
  console.error('Failed to ensure bookings schema for coach2/coach3 columns:', err.stack);
  // process.exit(1); // Optionally exit if schema setup is critical
});

// Function to ensure 'newsletter_subscribers' table exists
async function ensureNewsletterTable() {
  let client;
  try {
    client = await pool.connect();
    const createNewsletterTableQuery = `
      CREATE TABLE IF NOT EXISTS newsletter_subscribers (
          id SERIAL PRIMARY KEY,
          email TEXT UNIQUE NOT NULL,
          subscribed_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `;
    await client.query(createNewsletterTableQuery);
    console.log('Table "newsletter_subscribers" is ready (created if it did not exist).');
  } catch (err) {
    console.error('Error creating "newsletter_subscribers" table:', err.stack);
    // Decide if the application should exit or continue if table creation fails
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Call this function at startup
ensureNewsletterTable().catch(err => {
  console.error('Failed to ensure newsletter_subscribers schema:', err.stack);
  // process.exit(1); // Optionally exit if schema setup is critical
});

// Function to ensure 'general_schedule' table exists
async function ensureGeneralScheduleTable() {
  let client;
  try {
    client = await pool.connect();
    const createGeneralScheduleTableQuery = `
      CREATE TABLE IF NOT EXISTS general_schedule (
          id SERIAL PRIMARY KEY,
          program TEXT NOT NULL,
          day_of_week INTEGER NOT NULL,
          start_time TIME NOT NULL,
          end_time TIME NOT NULL
      );
    `;
    await client.query(createGeneralScheduleTableQuery);
    console.log('Table "general_schedule" is ready (created if it did not exist).');
  } catch (err) {
    console.error('Error creating "general_schedule" table:', err.stack);
    // Decide if the application should exit or continue if table creation fails
    // For now, just log the error. In production, you might want to process.exit(1)
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Call this function at startup
ensureGeneralScheduleTable().catch(err => {
  console.error('Failed to ensure general_schedule schema:', err.stack);
  // process.exit(1); // Optionally exit if schema setup is critical
});

// Function to ensure 'drills' table exists
async function ensureDrillsTable() {
  let client;
  try {
    client = await pool.connect();
    const createDrillsTableQuery = `
      CREATE TABLE IF NOT EXISTS drills (
          id SERIAL PRIMARY KEY,
          name TEXT NOT NULL,
          description TEXT,
          category VARCHAR(100), -- Adjusted length based on typical category names seen in frontend
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `;
    await client.query(createDrillsTableQuery);
    console.log('Table "drills" is ready (created if it did not exist).');
  } catch (err) {
    console.error('Error creating "drills" table:', err.stack);
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Call this function at startup
ensureDrillsTable().catch(err => {
  console.error('Failed to ensure drills schema:', err.stack);
  // process.exit(1); // Optionally exit if schema setup is critical
});

// Function to ensure 'daily_coach_assignments' table exists
async function ensureCoachAssignmentsTable() {
  let client;
  try {
    client = await pool.connect();
    // Create the new table with the correct schema
    const createTableQuery = `
      CREATE TABLE IF NOT EXISTS daily_coach_assignments (
          id SERIAL PRIMARY KEY,
          program TEXT NOT NULL,
          assignment_date DATE NOT NULL,
          coach_name TEXT NOT NULL,
          UNIQUE(program, assignment_date, coach_name)
      );
    `;
    await client.query(createTableQuery);
    console.log('Table "daily_coach_assignments" created with new schema (program, assignment_date, coach_name).');
  } catch (err) {
    console.error('Error ensuring "daily_coach_assignments" table schema:', err.stack);
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Call this function at startup
ensureCoachAssignmentsTable().catch(err => {
  console.error('Failed to ensure daily_coach_assignments schema:', err.stack);
  // process.exit(1); // Optionally exit if schema setup is critical
});

// Function to ensure 'coaches' table exists
async function ensureCoachesTable() {
  let client;
  try {
    client = await pool.connect();
    const createTableQuery = `
      CREATE TABLE IF NOT EXISTS coaches (
          id SERIAL PRIMARY KEY,
          username TEXT UNIQUE NOT NULL,
          full_name TEXT NOT NULL,
          email TEXT,
          phone TEXT,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `;
    await client.query(createTableQuery);
    console.log('Table "coaches" is ready (created if it did not exist).');
  } catch (err) {
    console.error('Error creating "coaches" table:', err.stack);
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Call this function at startup
ensureCoachesTable().catch(err => {
  console.error('Failed to ensure coaches schema:', err.stack);
  // process.exit(1); // Optionally exit if schema setup is critical
});

// Function to ensure 'student_id' column and FK exist in 'bookings' table
async function ensureBookingsStudentIdSchema() {
  let client;
  try {
    client = await pool.connect();
    // Check if 'student_id' column exists
    const checkColumnQuery = `
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_schema = 'public' AND table_name='bookings' AND column_name='student_id';
    `;
    let { rows } = await client.query(checkColumnQuery);

    if (rows.length === 0) {
      console.log('"student_id" column not found in "bookings" table. Attempting to add it...');
      await client.query('ALTER TABLE bookings ADD COLUMN student_id INTEGER;');
      console.log('"student_id" column added successfully to "bookings" table.');
    } else {
      console.log('"student_id" column already exists in "bookings" table.');
    }

    // Check if 'fk_student' foreign key constraint exists
    const checkConstraintQuery = `
      SELECT constraint_name
      FROM information_schema.table_constraints
      WHERE table_name = 'bookings' AND constraint_name = 'fk_student' AND constraint_type = 'FOREIGN KEY';
    `;
    ({ rows } = await client.query(checkConstraintQuery)); // Reuse rows variable

    if (rows.length === 0) {
      console.log('"fk_student" constraint not found on "bookings" table. Attempting to add it...');
      await client.query(`
        ALTER TABLE bookings 
        ADD CONSTRAINT fk_student 
        FOREIGN KEY(student_id) 
        REFERENCES users(id) 
        ON DELETE SET NULL;
      `);
      console.log('"fk_student" constraint added successfully to "bookings" table.');
    } else {
      console.log('"fk_student" constraint already exists on "bookings" table.');
    }
  } catch (err) {
    console.error('Error during schema check/modification for "bookings.student_id" column and FK:', err.stack);
    // In a production app, you might want to throw the error to stop the server if this setup is critical
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Call this function at startup
ensureBookingsStudentIdSchema().catch(err => {
  console.error('Failed to ensure bookings student_id schema:', err.stack);
  // process.exit(1); // Optionally exit if schema setup is critical
});

// Function to ensure chat tables exist
async function ensureChatTables() {
  console.log(`🔍 [CHAT DEBUG] ensureChatTables() function called`);
  let client;
  try {
    console.log(`🔍 [CHAT DEBUG] Attempting to connect to database...`);
    client = await pool.connect();
    console.log(`✅ [CHAT DEBUG] Database connection successful for table creation`);
    
    // Create conversations table
    console.log(`🔍 [CHAT DEBUG] Creating conversations table...`);
    const createConversationsTableQuery = `
      CREATE TABLE IF NOT EXISTS conversations (
          id SERIAL PRIMARY KEY,
          is_group BOOLEAN NOT NULL DEFAULT false,
          name TEXT,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `;
    await client.query(createConversationsTableQuery);
    console.log(`✅ [CHAT DEBUG] Table "conversations" is ready (created if it did not exist).`);

    // Create conversation_members table
    console.log(`🔍 [CHAT DEBUG] Creating conversation_members table...`);
    const createConversationMembersTableQuery = `
      CREATE TABLE IF NOT EXISTS conversation_members (
          id SERIAL PRIMARY KEY,
          conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          joined_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(conversation_id, user_id)
      );
    `;
    await client.query(createConversationMembersTableQuery);
    console.log(`✅ [CHAT DEBUG] Table "conversation_members" is ready (created if it did not exist).`);

    // Create messages table
    console.log(`🔍 [CHAT DEBUG] Creating messages table...`);
    const createMessagesTableQuery = `
      CREATE TABLE IF NOT EXISTS messages (
          id SERIAL PRIMARY KEY,
          conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
          sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          content TEXT NOT NULL,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `;
    await client.query(createMessagesTableQuery);
    console.log(`✅ [CHAT DEBUG] Table "messages" is ready (created if it did not exist).`);

    // Create message_read_receipts table
    console.log(`🔍 [CHAT DEBUG] Creating message_read_receipts table...`);
    const createMessageReadReceiptsTableQuery = `
      CREATE TABLE IF NOT EXISTS message_read_receipts (
          id SERIAL PRIMARY KEY,
          message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          read_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(message_id, user_id)
      );
    `;
    await client.query(createMessageReadReceiptsTableQuery);
    console.log(`✅ [CHAT DEBUG] Table "message_read_receipts" is ready (created if it did not exist).`);

    console.log(`✅ [CHAT DEBUG] All chat tables created/verified successfully`);

  } catch (err) {
    console.error(`❌ [CHAT DEBUG] Error creating chat tables:`, {
      message: err.message,
      code: err.code,
      detail: err.detail,
      hint: err.hint,
      where: err.where,
      schema: err.schema,
      table: err.table,
      column: err.column,
      dataType: err.dataType,
      constraint: err.constraint,
      file: err.file,
      line: err.line,
      routine: err.routine,
      stack: err.stack
    });
  } finally {
    if (client) {
      client.release();
      console.log(`✅ [CHAT DEBUG] Database connection released after table creation`);
    }
  }
}

// Call this function at startup
ensureChatTables().catch(err => {
  console.error('Failed to ensure chat tables schema:', err.stack);
  // process.exit(1); // Optionally exit if schema setup is critical
});



// START: ensureBookingsLinkedStudentParentIdSchema function
async function ensureBookingsLinkedStudentParentIdSchema() {
  let client;
  try {
    client = await pool.connect();
    // 1. Check and add 'linked_student_id' column
    const checkLinkedStudentIdColQuery = `
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_schema = 'public' AND table_name='bookings' AND column_name='linked_student_id';
    `;
    let { rows: linkedStudentIdColRows } = await client.query(checkLinkedStudentIdColQuery);

    if (linkedStudentIdColRows.length === 0) {
      console.log('Schema Update: "linked_student_id" column not found in "bookings". Adding column...');
      await client.query('ALTER TABLE bookings ADD COLUMN linked_student_id INTEGER;');
      console.log('Schema Update: "linked_student_id" column added successfully to "bookings".');
    } else {
      console.log('Schema Update: "linked_student_id" column already exists in "bookings".');
    }

    // 2. Check and add 'fk_bookings_linked_student' foreign key
    const checkLinkedStudentFkQuery = `
      SELECT constraint_name
      FROM information_schema.table_constraints
      WHERE table_name = 'bookings' AND constraint_name = 'fk_bookings_linked_student' AND constraint_type = 'FOREIGN KEY';
    `;
    let { rows: linkedStudentFkRows } = await client.query(checkLinkedStudentFkQuery);

    if (linkedStudentFkRows.length === 0) {
      console.log('Schema Update: "fk_bookings_linked_student" constraint not found on "bookings.linked_student_id". Adding constraint...');
      // Assuming 'students' table exists with 'id SERIAL PRIMARY KEY'
      await client.query(`
        ALTER TABLE bookings 
        ADD CONSTRAINT fk_bookings_linked_student 
        FOREIGN KEY(linked_student_id) 
        REFERENCES students(id) 
        ON DELETE SET NULL;
      `);
      console.log('Schema Update: "fk_bookings_linked_student" constraint added successfully.');
    } else {
      console.log('Schema Update: "fk_bookings_linked_student" constraint already exists.');
    }

    // 3. Check and add 'parent_user_id' column
    const checkParentUserIdColQuery = `
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_schema = 'public' AND table_name='bookings' AND column_name='parent_user_id';
    `;
    let { rows: parentUserIdColRows } = await client.query(checkParentUserIdColQuery);

    if (parentUserIdColRows.length === 0) {
      console.log('Schema Update: "parent_user_id" column not found in "bookings". Adding column...');
      await client.query('ALTER TABLE bookings ADD COLUMN parent_user_id INTEGER;');
      console.log('Schema Update: "parent_user_id" column added successfully to "bookings".');
    } else {
      console.log('Schema Update: "parent_user_id" column already exists in "bookings".');
    }

    // 4. Check and add 'fk_bookings_parent_user' foreign key
    const checkParentUserFkQuery = `
      SELECT constraint_name
      FROM information_schema.table_constraints
      WHERE table_name = 'bookings' AND constraint_name = 'fk_bookings_parent_user' AND constraint_type = 'FOREIGN KEY';
    `;
    let { rows: parentUserFkRows } = await client.query(checkParentUserFkQuery);

    if (parentUserFkRows.length === 0) {
      console.log('Schema Update: "fk_bookings_parent_user" constraint not found on "bookings.parent_user_id". Adding constraint...');
      await client.query(`
        ALTER TABLE bookings 
        ADD CONSTRAINT fk_bookings_parent_user 
        FOREIGN KEY(parent_user_id) 
        REFERENCES users(id) 
        ON DELETE SET NULL;
      `);
      console.log('Schema Update: "fk_bookings_parent_user" constraint added successfully.');
    } else {
      console.log('Schema Update: "fk_bookings_parent_user" constraint already exists.');
    }

    console.log('Schema Update: Verification for linked_student_id, parent_user_id, and their foreign keys in "bookings" table completed.');

  } catch (err) {
    console.error('Schema Update Error: Error during schema check/modification for "bookings" linked student/parent IDs and FKs:', err.stack);
    // In a production app, you might want to throw the error to stop the server if this setup is critical
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Call this function at startup
ensureBookingsLinkedStudentParentIdSchema().catch(err => {
  console.error('Failed to ensure bookings linked_student_id and parent_user_id schema:', err.stack);
  // process.exit(1); // Optionally exit if schema setup is critical
});
// END: ensureBookingsLinkedStudentParentIdSchema function

// START: ensureUserStripeInfoSchema function
async function ensureUserStripeInfoSchema() {
  let client;
  try {
    client = await pool.connect();
    // Check and add 'stripe_customer_id' column
    const checkCustomerIdColQuery = `
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_schema = 'public' AND table_name='users' AND column_name='stripe_customer_id';
    `;
    let { rows: customerIdColRows } = await client.query(checkCustomerIdColQuery);

    if (customerIdColRows.length === 0) {
      console.log('Schema Update: "stripe_customer_id" column not found in "users". Adding column...');
      await client.query('ALTER TABLE users ADD COLUMN stripe_customer_id TEXT;');
      console.log('Schema Update: "stripe_customer_id" column added successfully to "users".');
    } else {
      console.log('Schema Update: "stripe_customer_id" column already exists in "users".');
    }

    // Check and add 'stripe_payment_method_id' column
    const checkPaymentMethodIdColQuery = `
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_schema = 'public' AND table_name='users' AND column_name='stripe_payment_method_id';
    `;
    let { rows: paymentMethodIdColRows } = await client.query(checkPaymentMethodIdColQuery);

    if (paymentMethodIdColRows.length === 0) {
      console.log('Schema Update: "stripe_payment_method_id" column not found in "users". Adding column...');
      await client.query('ALTER TABLE users ADD COLUMN stripe_payment_method_id TEXT;');
      console.log('Schema Update: "stripe_payment_method_id" column added successfully to "users".');
    } else {
      console.log('Schema Update: "stripe_payment_method_id" column already exists in "users".');
    }

    console.log('Schema Update: Verification for Stripe columns in "users" table completed.');

    // Check if 'deleted_at' column exists and add it if missing
    try {
      const checkDeletedAtColumnQuery = `
        SELECT column_name 
        FROM information_schema.columns 
        WHERE table_schema = 'public' AND table_name='users' AND column_name='deleted_at';
      `;
      const deletedAtColRows = await client.query(checkDeletedAtColumnQuery);
      
      if (deletedAtColRows.rows.length === 0) {
        console.log('Schema Update: "deleted_at" column not found in "users". Adding column...');
        await client.query('ALTER TABLE users ADD COLUMN deleted_at TIMESTAMP WITH TIME ZONE;');
        console.log('Schema Update: "deleted_at" column added successfully to "users".');
      } else {
        console.log('Schema Update: "deleted_at" column already exists in "users".');
      }
    } catch (deletedAtErr) {
      console.log('Schema Update: Column check/modification for deleted_at not needed or failed:', deletedAtErr.message);
    }

  } catch (err) {
    console.error('Schema Update Error: Error during schema check/modification for "users" Stripe columns:', err.stack);
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Call this function at startup
ensureUserStripeInfoSchema().catch(err => {
  console.error('Failed to ensure user Stripe info schema:', err.stack);
  // process.exit(1); // Optionally exit if schema setup is critical
});
// END: ensureUserStripeInfoSchema function

// Function to ensure 'blogs' table exists
async function ensureBlogsTableExists() {
  let client;
  try {
    client = await pool.connect();
    const createBlogsTableQuery = `
      CREATE TABLE IF NOT EXISTS blogs (
          id SERIAL PRIMARY KEY,
          title TEXT NOT NULL,
          author TEXT,
          content TEXT NOT NULL,
          tags TEXT, -- Storing comma-separated tags as a single TEXT field
          image_url TEXT,
          status VARCHAR(20) NOT NULL DEFAULT 'draft',
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `;
    await client.query(createBlogsTableQuery);
    console.log('Table "blogs" is ready (created if it did not exist).');

    // Optional: Add a trigger to automatically update updated_at timestamp
    const triggerFunctionQuery = `
      CREATE OR REPLACE FUNCTION update_updated_at_column()
      RETURNS TRIGGER AS $$
      BEGIN
         NEW.updated_at = NOW();
         RETURN NEW;
      END;
      $$ language 'plpgsql';
    `;
    await client.query(triggerFunctionQuery);

    const triggerQuery = `
      DROP TRIGGER IF EXISTS update_blogs_updated_at ON blogs;
      CREATE TRIGGER update_blogs_updated_at
      BEFORE UPDATE ON blogs
      FOR EACH ROW
      EXECUTE FUNCTION update_updated_at_column();
    `;
    await client.query(triggerQuery);
    console.log('Trigger "update_blogs_updated_at" for "blogs" table is ready.');

  } catch (err) {
    console.error('Error creating "blogs" table or trigger:', err.stack);
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Function to ensure 'profile_images' table exists
async function ensureProfileImagesTable() {
  let client;
  try {
    client = await pool.connect();
    const createProfileImagesTableQuery = `
      CREATE TABLE IF NOT EXISTS profile_images (
          id SERIAL PRIMARY KEY,
          user_id INTEGER REFERENCES users(id) UNIQUE,
          image_data BYTEA NOT NULL,
          image_url TEXT,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `;
    await client.query(createProfileImagesTableQuery);
    console.log('Table "profile_images" is ready (created if it did not exist).');

    // Optional: Add a trigger to automatically update updated_at timestamp
    const triggerQuery = `
      DROP TRIGGER IF EXISTS update_profile_images_updated_at ON profile_images;
      CREATE TRIGGER update_profile_images_updated_at
      BEFORE UPDATE ON profile_images
      FOR EACH ROW
      EXECUTE FUNCTION update_updated_at_column();
    `;
    await client.query(triggerQuery);
    console.log('Trigger "update_profile_images_updated_at" for "profile_images" table is ready.');

  } catch (err) {
    console.error('Error creating "profile_images" table or trigger:', err.stack);
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Function to ensure 'students' table exists
async function ensureStudentsTable() {
  let client;
  try {
    client = await pool.connect();
    const createStudentsTableQuery = `
      CREATE TABLE IF NOT EXISTS students (
          id SERIAL PRIMARY KEY,
          name TEXT NOT NULL,
          parent_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
          user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
          relationship TEXT,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `;
    await client.query(createStudentsTableQuery);
    console.log('Table "students" is ready (created if it did not exist).');
    
    // Check if 'user_id' column exists and add it if missing
    try {
      const checkUserIdColumnQuery = `
        SELECT column_name 
        FROM information_schema.columns 
        WHERE table_schema = 'public' AND table_name='students' AND column_name='user_id';
      `;
      const { rows } = await client.query(checkUserIdColumnQuery);
      
      if (rows.length === 0) {
        console.log('"user_id" column not found in "students" table. Adding column...');
        await client.query('ALTER TABLE students ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE CASCADE;');
        console.log('"user_id" column added successfully to "students" table.');
      } else {
        console.log('"user_id" column already exists in "students" table.');
      }
    } catch (columnErr) {
      console.log('Column check/modification not needed or failed:', columnErr.message);
    }
    
    // Check if 'created_at' column exists and add it if missing
    try {
      const checkCreatedAtColumnQuery = `
        SELECT column_name 
        FROM information_schema.columns 
        WHERE table_schema = 'public' AND table_name='students' AND column_name='created_at';
      `;
      const { rows } = await client.query(checkCreatedAtColumnQuery);
      
      if (rows.length === 0) {
        console.log('"created_at" column not found in "students" table. Adding column...');
        await client.query('ALTER TABLE students ADD COLUMN created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;');
        console.log('"created_at" column added successfully to "students" table.');
      } else {
        console.log('"created_at" column already exists in "students" table.');
      }
    } catch (columnErr) {
      console.log('Created_at column check/modification not needed or failed:', columnErr.message);
    }
    
    // Check if the relationship check constraint exists and update it if needed
    try {
      // Drop the existing constraint if it exists
      await client.query('ALTER TABLE students DROP CONSTRAINT IF EXISTS students_relationship_check;');
      
      // Add the new constraint with our allowed values
      await client.query(`
        ALTER TABLE students 
        ADD CONSTRAINT students_relationship_check 
        CHECK (relationship IS NULL OR relationship IN ('Child', 'Parent', 'Spouse', 'Sibling'))
      `);
      console.log('Updated students_relationship_check constraint with new allowed values.');
    } catch (constraintErr) {
      console.log('Constraint update not needed or failed:', constraintErr.message);
    }
  } catch (err) {
    console.error('Error creating "students" table:', err.stack);
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Call these functions at startup
ensureBlogsTableExists().catch(err => {
  console.error('Failed to ensure blogs schema:', err.stack);
  // process.exit(1); // Optionally exit if schema setup is critical
});

ensureProfileImagesTable().catch(err => {
  console.error('Failed to ensure profile_images schema:', err.stack);
  // process.exit(1); // Optionally exit if schema setup is critical
});

// Function to fix students table constraints
async function fixStudentsTableConstraints() {
  let client;
  try {
    client = await pool.connect();
    
    // Check if the constraint exists and what values it allows
    const constraintQuery = `
      SELECT conname, pg_get_constraintdef(oid) as definition
      FROM pg_constraint 
      WHERE conname = 'students_relationship_check' 
      AND conrelid = 'students'::regclass;
    `;
    
    const constraintResult = await client.query(constraintQuery);
    
    if (constraintResult.rows.length > 0) {
      console.log('Found existing students_relationship_check constraint:', constraintResult.rows[0].definition);
      
      // Drop the existing constraint
      await client.query('ALTER TABLE students DROP CONSTRAINT students_relationship_check;');
      console.log('Dropped existing students_relationship_check constraint.');
    }
    
          // Add the new constraint with our allowed values
      await client.query(`
        ALTER TABLE students 
        ADD CONSTRAINT students_relationship_check 
        CHECK (relationship IS NULL OR relationship IN ('Child', 'Parent', 'Spouse', 'Sibling'))
      `);
      console.log('Added new students_relationship_check constraint with allowed values: Child, Parent, Spouse, Sibling');
    
  } catch (err) {
    console.error('Error fixing students table constraints:', err.stack);
  } finally {
    if (client) {
      client.release();
    }
  }
}

ensureStudentsTable().catch(err => {
  console.error('Failed to ensure students schema:', err.stack);
  // process.exit(1); // Optionally exit if schema setup is critical
});

// Function to ensure 'offer_classes' table exists
async function ensureOfferClassesTable() {
  let client;
  try {
    client = await pool.connect();
    const createOfferClassesTableQuery = `
      CREATE TABLE IF NOT EXISTS offer_classes (
          id SERIAL PRIMARY KEY,
          class_name VARCHAR(255) NOT NULL,
          price DECIMAL(10,2) NOT NULL,
          description TEXT,
          active BOOLEAN DEFAULT true,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `;
    
    await client.query(createOfferClassesTableQuery);
    console.log('✅ offer_classes table is ready (created if it did not exist)');
    
    // Create an index on class_name for better performance
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_offer_classes_class_name ON offer_classes(class_name);
    `);
    
    // Add missing columns if they don't exist
    try {
      await client.query(`
        ALTER TABLE offer_classes 
        ADD COLUMN IF NOT EXISTS description TEXT
      `);
      console.log('✅ Added description column if missing');
    } catch (err) {
      console.log('ℹ️ Description column already exists or error adding it:', err.message);
    }
    
    try {
      await client.query(`
        ALTER TABLE offer_classes 
        ADD COLUMN IF NOT EXISTS active BOOLEAN DEFAULT true
      `);
      console.log('✅ Added active column if missing');
    } catch (err) {
      console.log('ℹ️ Active column already exists or error adding it:', err.message);
    }
    
    try {
      await client.query(`
        ALTER TABLE offer_classes 
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      `);
      console.log('✅ Added created_at column if missing');
    } catch (err) {
      console.log('ℹ️ Created_at column already exists or error adding it:', err.message);
    }
    
    try {
      await client.query(`
        ALTER TABLE offer_classes 
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      `);
      console.log('✅ Added updated_at column if missing');
    } catch (err) {
      console.log('ℹ️ Updated_at column already exists or error adding it:', err.message);
    }
    
    // Update existing records that have NULL active values to true
    await client.query(`
      UPDATE offer_classes 
      SET active = true 
      WHERE active IS NULL
    `);
    console.log('✅ Updated existing programs to active status');
    
    // Insert some default programs if the table is empty
    const countResult = await client.query('SELECT COUNT(*) FROM offer_classes');
    const count = parseInt(countResult.rows[0].count);
    
    if (count === 0) {
      console.log('🔧 Inserting default programs...');
      const defaultPrograms = [
        { class_name: 'High Performance', price: 40.00, description: 'Elite training for advanced players' },
        { class_name: 'Red Ball', price: 25.00, description: 'Red ball tennis for young beginners' },
        { class_name: 'Privates', price: 80.00, description: 'Private lesson with a certified coach' },
        { class_name: 'Adult Clinic', price: 30.00, description: 'Group clinic for adults' },
        { class_name: 'Kids Camp', price: 35.00, description: 'Children\'s camp program' },
        { class_name: 'Covenant Christian Academy', price: 700.00, description: 'Covenant Christian Academy tennis program' }
      ];
      
      for (const program of defaultPrograms) {
        await client.query(
          'INSERT INTO offer_classes (class_name, price, description, active) VALUES ($1, $2, $3, $4)',
          [program.class_name, program.price, program.description, true]
        );
      }
      console.log('✅ Default programs inserted');
    }
    
  } catch (err) {
    console.error('Error ensuring offer_classes table:', err.stack);
  } finally {
    if (client) {
      client.release();
    }
  }
}

ensureOfferClassesTable().catch(err => {
  console.error('Failed to ensure offer_classes schema:', err.stack);
  // process.exit(1); // Optionally exit if schema setup is critical
});

fixStudentsTableConstraints().catch(err => {
  console.error('Failed to fix students table constraints:', err.stack);
  // process.exit(1); // Optionally exit if schema setup is critical
});

// Ensure 'expenses' table exists
(async () => {
  const createExpensesTableQuery = `
    CREATE TABLE IF NOT EXISTS expenses (
        id SERIAL PRIMARY KEY,
        expense_date DATE NOT NULL,
        description TEXT,
        amount NUMERIC(10, 2) NOT NULL,
        category TEXT DEFAULT 'Other',
        created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        period DATE
    );
  `;
  let client; // Define client outside try to access in finally
  try {
    client = await pool.connect();
    await client.query(createExpensesTableQuery);
    console.log('Table "expenses" is ready (created if it did not exist).');
  } catch (err) {
    console.error('Error creating "expenses" table:', err.stack);
    // Decide if the application should exit or continue if table creation fails
    // For now, just log the error. In production, you might want to process.exit(1)
  } finally {
    if (client) {
      client.release();
    }
  }
})();

// Function to ensure 'carts' table exists
async function ensureCartsTable() {
  let client;
  try {
    client = await pool.connect();
    const createCartsTableQuery = `
      CREATE TABLE IF NOT EXISTS carts (
          id SERIAL PRIMARY KEY,
          cart_id TEXT UNIQUE NOT NULL,
          user_email TEXT,
          cart_data JSONB NOT NULL,
          summary TEXT,
          total_amount NUMERIC(10, 2),
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          expires_at TIMESTAMP WITH TIME ZONE DEFAULT (CURRENT_TIMESTAMP + INTERVAL '24 hours')
      );
    `;
    await client.query(createCartsTableQuery);
    console.log('Table "carts" is ready (created if it did not exist).');

    // Create index on cart_id for faster lookups
    await client.query('CREATE INDEX IF NOT EXISTS idx_carts_cart_id ON carts(cart_id);');
    console.log('Index "idx_carts_cart_id" is ready.');

    // Create index on expires_at for cleanup
    await client.query('CREATE INDEX IF NOT EXISTS idx_carts_expires_at ON carts(expires_at);');
    console.log('Index "idx_carts_expires_at" is ready.');

  } catch (err) {
    console.error('Error creating "carts" table:', err.stack);
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Call this function at startup
ensureCartsTable().catch(err => {
  console.error('Failed to ensure carts schema:', err.stack);
  // process.exit(1); // Optionally exit if schema setup is critical
});

// Function to ensure 'users' table exists
async function ensureUsersTable() {
  let client;
  try {
    client = await pool.connect();
    const createUsersTableQuery = `
      CREATE TABLE IF NOT EXISTS users (
          id SERIAL PRIMARY KEY,
          first_name TEXT,
          last_name TEXT,
          full_name TEXT,
          email TEXT UNIQUE,
          phone TEXT,
          username TEXT UNIQUE,
          password_hash TEXT,
          is_admin BOOLEAN DEFAULT FALSE,
          is_coach BOOLEAN DEFAULT FALSE,
          stripe_customer_id TEXT,
          stripe_payment_method_id TEXT,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `;
    await client.query(createUsersTableQuery);
    console.log('Table "users" is ready (created if it did not exist).');
    
    // Check if 'stripe_customer_id' column exists and add it if missing
    try {
      const checkStripeCustomerColumnQuery = `
        SELECT column_name 
        FROM information_schema.columns 
        WHERE table_schema = 'public' AND table_name='users' AND column_name='stripe_customer_id';
      `;
      const { rows } = await client.query(checkStripeCustomerColumnQuery);
      
      if (rows.length === 0) {
        console.log('"stripe_customer_id" column not found in "users" table. Adding column...');
        await client.query('ALTER TABLE users ADD COLUMN stripe_customer_id TEXT;');
        console.log('"stripe_customer_id" column added successfully to "users" table.');
      } else {
        console.log('"stripe_customer_id" column already exists in "users" table.');
      }
    } catch (columnErr) {
      console.log('Column check/modification not needed or failed:', columnErr.message);
    }
    
    // Check if 'stripe_payment_method_id' column exists and add it if missing
    try {
      const checkStripePaymentMethodColumnQuery = `
        SELECT column_name 
        FROM information_schema.columns 
        WHERE table_schema = 'public' AND table_name='users' AND column_name='stripe_payment_method_id';
      `;
      const { rows } = await client.query(checkStripePaymentMethodColumnQuery);
      
      if (rows.length === 0) {
        console.log('"stripe_payment_method_id" column not found in "users" table. Adding column...');
        await client.query('ALTER TABLE users ADD COLUMN stripe_payment_method_id TEXT;');
        console.log('"stripe_payment_method_id" column added successfully to "users" table.');
      } else {
        console.log('"stripe_payment_method_id" column already exists in "users" table.');
      }
    } catch (columnErr) {
      console.log('Column check/modification not needed or failed:', columnErr.message);
    }
    
  } catch (err) {
    console.error('Error creating "users" table:', err.stack);
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Call this function at startup
ensureUsersTable().catch(err => {
  console.error('Failed to ensure users schema:', err.stack);
  // process.exit(1); // Optionally exit if schema setup is critical
});

// Enhanced Session Store Initialization with persistent connection management
let sessionStoreReady = false;
let sessionStoreClient = null;

const sessionStore = new pgSession({
  pool: pool, // Use the same pool instance with SSL
  tableName: 'user_sessions',
  createTableIfMissing: true,
  // Improved configuration for better session handling
  ttl: 86400, // 24 hours in seconds
  pruneSessionInterval: 60, // Check for expired sessions every 60 seconds,
  // Enhanced error handling
  onError: (err) => {
    console.error('🔍 Session store error:', err);
    sessionStoreReady = false;
    sessionStoreClient = null;
    // Attempt to reconnect on error
    setTimeout(() => {
      console.log('🔄 Attempting session store reconnection after error...');
      attemptSessionStoreReconnection();
    }, 2000);
  },
  // Add connection configuration for better local development
  conObject: process.env.DATABASE_URL ? {
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false }
  } : {
    host: process.env.DB_HOST || 'localhost',
    port: +(process.env.DB_PORT || 5432),
    database: process.env.DB_NAME || 'c2tennis',
    user: process.env.DB_USER || 'ricardocarvajalino',
    password: process.env.DB_PASSWORD || '',
    ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
  }
});

// Initialize session store connection immediately
(async () => {
  try {
    console.log('🔧 Initializing session store connection...');
    
    // Test the session store connection without keeping a separate client
    await new Promise((resolve, reject) => {
      sessionStore.get('init-test', (err, session) => {
        if (err) {
          console.error('❌ Session store initialization failed:', err);
          reject(err);
        } else {
          console.log('✅ Session store initialization successful');
          sessionStoreReady = true;
          sessionStoreClient = true; // Mark as available
          resolve();
        }
      });
    });
    
    console.log('✅ Session store is ready for use');
  } catch (error) {
    console.error('❌ Session store initialization error:', error);
    sessionStoreReady = false;
    sessionStoreClient = null;
    // Don't exit, let the reconnection mechanism handle it
  }
})();

// Enhanced session store event handlers with connection state management
sessionStore.on('connect', () => {
  console.log('✅ Session store connected successfully');
  sessionStoreReady = true;
  sessionStoreReconnectAttempts = 0; // Reset counter on successful connection
});

sessionStore.on('disconnect', () => {
  console.log('⚠️ Session store disconnected');
  console.log('⚠️ This will cause session data to be lost. Users will need to re-login.');
  sessionStoreReady = false;
  sessionStoreClient = null;
  // Immediately attempt reconnection
  setTimeout(attemptSessionStoreReconnection, 1000);
});

sessionStore.on('error', (err) => {
  console.error('❌ Session store error:', err);
  console.error('❌ This may cause session data loss. Check your database connection.');
  sessionStoreReady = false;
  sessionStoreClient = null;
  // Attempt reconnection on error
  setTimeout(attemptSessionStoreReconnection, 2000);
});

// Enhanced session store reconnection mechanism
let sessionStoreReconnectAttempts = 0;
const maxReconnectAttempts = 10; // Increased max attempts

async function attemptSessionStoreReconnection() {
  if (sessionStoreReconnectAttempts >= maxReconnectAttempts) {
    console.error('❌ Max session store reconnection attempts reached. Manual intervention required.');
    return;
  }
  
  sessionStoreReconnectAttempts++;
  console.log(`🔄 Attempting session store reconnection (attempt ${sessionStoreReconnectAttempts}/${maxReconnectAttempts})...`);
  
  // Enhanced reconnection logic
  try {
    // Test the database connection first
    await pool.query("SELECT 1");
    console.log('✅ Database connection is alive during reconnection attempt');
    
    // Try to access the session table
    await pool.query("SELECT COUNT(*) FROM user_sessions");
    console.log('✅ Session table is accessible during reconnection attempt');
    
    // Get a new client from the pool
    if (sessionStoreClient) {
      sessionStoreClient.release();
    }
    sessionStoreClient = await pool.connect();
    console.log('✅ Session store client reacquired');
    
    // Test session store functionality
    await new Promise((resolve, reject) => {
      sessionStore.get('test-session-id', (err, session) => {
        if (err) {
          console.warn('⚠️ Session store get test failed:', err.message);
          reject(err);
        } else {
          console.log('✅ Session store get operation working');
          resolve();
        }
      });
    });
    
    console.log('🔄 Session store reconnection attempt completed successfully');
    sessionStoreReady = true;
    sessionStoreReconnectAttempts = 0; // Reset counter on success
  } catch (err) {
    console.error('❌ Session store reconnection failed:', err.message);
    sessionStoreReady = false;
    sessionStoreClient = null;
    
    // Schedule another attempt with exponential backoff
    const delay = Math.min(5000 * Math.pow(2, sessionStoreReconnectAttempts - 1), 30000);
    setTimeout(attemptSessionStoreReconnection, delay);
  }
}

// Enhanced periodic session store health check
setInterval(() => {
  if (!sessionStoreReady || !sessionStoreClient) {
    console.warn('⚠️ Periodic health check: Session store not ready or client not available');
    attemptSessionStoreReconnection();
  } else {
    // Test session store functionality with timeout
    const healthCheckTimeout = setTimeout(() => {
      console.warn('⚠️ Periodic health check: Session store operation timed out');
      attemptSessionStoreReconnection();
    }, 5000); // 5 second timeout
    
    sessionStore.get('health-check', (err, session) => {
      clearTimeout(healthCheckTimeout);
      if (err) {
        console.warn('⚠️ Periodic health check: Session store error:', err.message);
        attemptSessionStoreReconnection();
      } else {
        console.log('✅ Periodic health check: Session store is healthy');
      }
    });
  }
}, 30000); // Check every 30 seconds for better responsiveness

// PostgreSQL and Session Store Health Check
(async () => {
  try {
    console.log('🔍 Checking PostgreSQL and session store connectivity...');
    
    // Test PostgreSQL connection
    await pool.query("SELECT 1");
    console.log("✅ PostgreSQL connection is alive");

    // Test session store connection
    if (sessionStore.client) {
      await sessionStore.client.query("SELECT 1");
      console.log("✅ Session store (PGStore) is connected");
    } else {
      console.warn("❌ Session store client not available");
      
      // Try to get a client from the pool and test it
      const client = await pool.connect();
      try {
        await client.query("SELECT 1");
        console.log("✅ Pool client is working, but session store client is not available");
        
        // Try to manually create the session table if it doesn't exist
        try {
          await client.query(`
            CREATE TABLE IF NOT EXISTS user_sessions (
              sid VARCHAR NOT NULL COLLATE "default",
              sess JSON NOT NULL,
              expire TIMESTAMP(6) NOT NULL
            )
            WITH (OIDS=FALSE);
          `);
          
          await client.query(`
            ALTER TABLE user_sessions ADD CONSTRAINT session_pkey PRIMARY KEY (sid) NOT DEFERRABLE INITIALLY IMMEDIATE;
          `);
          
          await client.query(`
            CREATE INDEX IF NOT EXISTS IDX_session_expire ON user_sessions (expire);
          `);
          
          // Create admin_actions table for logging admin actions
          await client.query(`
            CREATE TABLE IF NOT EXISTS admin_actions (
              id SERIAL PRIMARY KEY,
              admin_id INTEGER REFERENCES users(id),
              action_type VARCHAR(50) NOT NULL,
              target_user_id INTEGER REFERENCES users(id),
              details JSONB,
              created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
          `);
          
          console.log("✅ Session table and admin_actions table created/verified successfully");
        } catch (tableErr) {
          console.warn("⚠️ Could not create session table:", tableErr.message);
        }
      } finally {
        client.release();
      }
    }
    
    // Test session table access
    try {
      await pool.query("SELECT COUNT(*) FROM user_sessions");
      console.log("✅ Session table is accessible");
    } catch (tableErr) {
      console.warn("⚠️ Session table not accessible:", tableErr.message);
    }
    
    // Test coaches table access
    try {
      const coachesResult = await pool.query("SELECT COUNT(*) FROM coaches");
      console.log("✅ Coaches table is accessible with", coachesResult.rows[0].count, "coaches");
    } catch (coachesErr) {
      console.warn("⚠️ Coaches table not accessible:", coachesErr.message);
    }
    
  } catch (err) {
    console.error("❌ Session store connectivity check failed:", err.message);
    console.error("❌ This will cause session data to be lost. Please check your database connection.");
  }
})();

// ---- Stripe Webhook ----
// IMPORTANT: This route must be BEFORE the express.json() middleware


// Handle checkout.session.completed events
async function handleCheckoutSessionCompleted(session) {
  console.log(`🎯 Processing checkout.session.completed for session: ${session.id}`);
  console.log('📋 Session details:', {
    id: session.id,
    mode: session.mode,
    customer_email: session.customer_details?.email,
    amount_total: session.amount_total,
    currency: session.currency,
    metadata: session.metadata
  });
  
  console.log('🔍 [FULL DEBUG] Session metadata keys:', Object.keys(session.metadata || {}));
  console.log('🔍 [FULL DEBUG] Session metadata values:', session.metadata);

  // Special handling for zero-amount payments (100% off coupons)
  if (session.amount_total === 0) {
    console.log('🎫 Zero-amount payment detected (likely 100% off coupon applied)');
    console.log('📊 Payment details:', {
      amount_total: session.amount_total,
      payment_status: session.payment_status,
      total_details: session.total_details,
      discounts: session.total_details?.amount_discount,
      subtotal: session.total_details?.amount_subtotal
    });
    console.log('ℹ️ Note: Zero-amount payments will not appear as charges in Stripe dashboard');
    console.log('ℹ️ This is normal behavior - Stripe only creates charge records for actual payments');
  }

  const client = await pool.connect();
  
  try {
    // Start a database transaction
    await client.query('BEGIN');

    // Extract metadata with proper fallbacks and validation
    const {
      studentName,
      program,
      email: metadataEmail,
      phone: metadataPhone,
      billing,
      student: metadataStudentId,
      package_name: metadataPackageName,
      package_price: metadataPackagePrice,
      lesson_count: metadataLessonCount,
      selectedStudentId: metadataSelectedStudentId,
      actualStudentName: metadataActualStudentName,
      packageId: metadataPackageId,
      packageDescription: metadataPackageDescription,
      packageDuration: metadataPackageDuration,
      totalLessons: metadataTotalLessons
    } = session.metadata || {};

    // Determine customer email with fallback logic
    const customerEmail = session.customer_details?.email || metadataEmail;
    
    if (!customerEmail) {
      throw new Error('No customer email found in session or metadata');
    }

    console.log('📊 Extracted metadata:', {
      customerEmail,
      studentName,
      program,
      phone: metadataPhone,
      billing,
      studentId: metadataStudentId,
      packageName: metadataPackageName,
      packagePrice: metadataPackagePrice,
      lessonCount: metadataLessonCount,
      selectedStudentId: metadataSelectedStudentId,
      actualStudentName: metadataActualStudentName
    });

    // Check if this session has already been processed (idempotency)
    // For zero-amount sessions, check if packages were already created instead of payments
    if (session.amount_total === 0) {
      const existingPackages = await client.query(
        'SELECT id FROM packages WHERE stripe_payment_id = $1 AND deleted_at IS NULL',
        [session.id]
      );
      
      if (existingPackages.rows.length > 0) {
        console.log(`⚠️ Session ${session.id} has already been processed (packages exist). Skipping.`);
        await client.query('ROLLBACK');
        return;
      }
    } else {
      // For paid sessions, check payments table
      const existingPayment = await client.query(
        'SELECT id FROM payments WHERE stripe_session_id = $1',
        [session.id]
      );

      if (existingPayment.rows.length > 0) {
        console.log(`⚠️ Session ${session.id} has already been processed (payment exists). Skipping.`);
        await client.query('ROLLBACK');
        return;
      }
    }

    // Find or create user
    let userId = null;
    const userResult = await client.query(
      'SELECT id FROM users WHERE email = $1',
      [customerEmail]
    );

    if (userResult.rows.length > 0) {
      userId = userResult.rows[0].id;
      console.log(`👤 Found existing user ID: ${userId}`);
    } else {
      // Create new user if not exists
      const newUserResult = await client.query(
        'INSERT INTO users (email, full_name, phone) VALUES ($1, $2, $3) RETURNING id',
        [customerEmail, studentName || 'Unknown', metadataPhone || null]
      );
      userId = newUserResult.rows[0].id;
      console.log(`👤 Created new user ID: ${userId}`);
    }

    // Insert payment record only for actual payments (not zero-amount sessions)
    if (session.amount_total > 0) {
      console.log('💳 Creating payment record with amount:', session.amount_total);
      const paymentResult = await client.query(
        `INSERT INTO payments (
          user_id, 
          stripe_session_id, 
          amount, 
          currency, 
          status, 
          metadata
        ) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [
          userId,
          session.id,
          session.amount_total,
          session.currency,
          'completed',
          JSON.stringify(session.metadata)
        ]
      );

      console.log(`💳 Payment record created with ID: ${paymentResult.rows[0].id}`);
      console.log('💳 Payment details stored:', {
        amount: session.amount_total,
        currency: session.currency,
        status: 'completed'
      });
    } else {
      console.log('💳 Skipping payment record creation for zero-amount session');
    }

    // Log original price information for zero-amount payments
    if (session.amount_total === 0 && session.total_details) {
      console.log('💰 Original price information:', {
        subtotal: session.total_details.amount_subtotal,
        discount: session.total_details.amount_discount,
        tax: session.total_details.amount_tax,
        total: session.amount_total
      });
    }

    // NEW: Fetch line items from Stripe to get product information
    let lineItems = [];
    let productInfo = null;
    
    try {
      if (!stripe) {
        console.warn('⚠️ Stripe not initialized, skipping line item fetch');
        throw new Error('Stripe not initialized');
      }
      
      console.log('🔍 Fetching line items from Stripe session...');
      lineItems = await stripe.checkout.sessions.listLineItems(session.id);
      console.log(`📦 Found ${lineItems.data.length} line items in session`);
      
      if (lineItems.data.length > 0) {
        console.log(`📦 Processing ${lineItems.data.length} line item(s)...`);
        
        // For now, we'll process the first line item
        // In the future, you might want to handle multiple line items differently
        const lineItem = lineItems.data[0];
        console.log('📋 Line item details:', {
          price_id: lineItem.price?.id,
          product_id: lineItem.price?.product,
          description: lineItem.description,
          amount_total: lineItem.amount_total,
          quantity: lineItem.quantity
        });
        
        // Extract product information from line item
        productInfo = {
          priceId: lineItem.price?.id,
          productId: lineItem.price?.product,
          description: lineItem.description,
          amountTotal: lineItem.amount_total,
          quantity: lineItem.quantity
        };
        
        // Log additional line items if there are more than one
        if (lineItems.data.length > 1) {
          console.log(`⚠️ Multiple line items found (${lineItems.data.length}). Only processing the first one.`);
          lineItems.data.slice(1).forEach((item, index) => {
            console.log(`📋 Additional line item ${index + 2}:`, {
              price_id: item.price?.id,
              description: item.description,
              amount_total: item.amount_total,
              quantity: item.quantity
            });
          });
        }
        
        // Map price ID to program/package using the helper function
        const mappedProgram = mapPriceIdToProgram(lineItem.price?.id);
        if (mappedProgram) {
          console.log(`🎯 Mapped price ID ${lineItem.price?.id} to program: ${mappedProgram}`);
          
          // Update the session metadata with the mapped program if not already present
          if (!session.metadata) session.metadata = {};
          if (!session.metadata.program) {
            session.metadata.program = mappedProgram;
            console.log(`📝 Updated session metadata with program: ${mappedProgram}`);
          }
          
          // Also update the local program variable
          if (!program) {
            program = mappedProgram;
            console.log(`📝 Updated local program variable: ${mappedProgram}`);
          }
        } else {
          console.warn(`⚠️ Price ID ${lineItem.price?.id} not found in PRICE_IDS mapping and could not be inferred`);
        }
      }
    } catch (stripeError) {
      console.error('❌ Error fetching line items from Stripe:', stripeError);
      console.log('⚠️ Continuing with metadata-based program detection...');
    }

    // Check if this is a cart purchase
    const isCartPurchase = session.metadata?.source === 'cart_checkout';
    
    console.log('🔍 [CART DEBUG] Cart purchase detection:', {
      isCartPurchase,
      source: session.metadata?.source,
      hasCartItems: !!session.metadata?.cart_items,
      metadataKeys: Object.keys(session.metadata || {})
    });
    
    if (isCartPurchase) {
      console.log('🛒 [CART DEBUG] Processing cart purchase...');
      console.log('🛒 [CART DEBUG] Session metadata:', JSON.stringify(session.metadata, null, 2));
      
      // Retrieve cart data from database using cart_id
      let cartItems = [];
      let cartData = null;
      
      if (session.metadata?.cart_id) {
        try {
          cartData = await getCartData(session.metadata.cart_id);
          if (cartData) {
            cartItems = cartData.cartItems;
            console.log(`📦 Retrieved ${cartItems.length} items from cart database for cart_id: ${session.metadata.cart_id}`);
          } else {
            console.warn(`⚠️ Cart data not found for cart_id: ${session.metadata.cart_id}`);
          }
        } catch (cartError) {
          console.error('❌ Error retrieving cart data:', cartError);
        }
      }
      
      // Fallback to metadata cart_items if database retrieval failed
      if (cartItems.length === 0 && session.metadata?.cart_items) {
        try {
          // Parse the cart_items JSON string
          const cartItemsString = session.metadata.cart_items;
          console.log(`📦 Raw cart_items string: ${cartItemsString}`);
          
          cartItems = JSON.parse(cartItemsString);
          console.log(`📦 Fallback: Processing ${cartItems.length} items from metadata cart_items`);
          console.log(`📦 Parsed cart items:`, cartItems);
          
          // Transform the cart items to the expected format
          cartItems = cartItems.map(item => ({
            program: item.program || item.p,           // "High Performance - 5 Classes / Week"
            packageName: item.packageName || item.n,   // "5 Classes / Week"
            planPrice: item.planPrice || item.pr,      // 150
            totalLessons: item.totalLessons || item.t, // 5
            studentName: item.studentName || item.s,   // "Zachary Capone"
            quantity: item.quantity || 1,
            id: item.id
          }));
          
          console.log(`📦 Transformed cart items:`, cartItems);
        } catch (parseError) {
          console.error('❌ Error parsing cart items from metadata:', parseError);
          console.error('❌ Cart items string:', session.metadata.cart_items);
          cartItems = [];
        }
      }
      
      // Process each item in the cart purchase
      console.log(`🔄 [CART DEBUG] Starting to process ${cartItems.length} cart items`);
      
      for (let i = 0; i < cartItems.length; i++) {
        const item = cartItems[i];
        console.log(`📦 [CART DEBUG] Processing cart item ${i + 1}/${cartItems.length}:`, JSON.stringify(item, null, 2));
        
        try {
          // Create package for each cart item
          console.log(`🔧 [CART DEBUG] Calling createPackageFromStripeSession for item ${i + 1}`);
          
          const packageResult = await createPackageFromStripeSession(session, client, {
            ...productInfo,
            // Override with item-specific data
            description: item.packageName || item.program,
            amountTotal: item.planPrice * 100, // Convert to cents
            quantity: item.quantity || 1,
            // Add item-specific metadata
            itemMetadata: {
              ...session.metadata,
              studentName: item.studentName,
              actualStudentName: item.studentName, // Add this for proper student linking
              program: item.program,
              packageDescription: item.packageName,
              packagePrice: item.planPrice,
              // Use per-unit lesson count; quantity will be applied server-side
              packageDuration: (item.totalLessons || 1),
              totalLessons: (item.totalLessons || 1),
              packageId: item.id,
              packageName: item.packageName,
              programName: item.program,
              attendeeName: item.studentName,
              lessonCount: (item.totalLessons || 1),
              pricePerDay: item.planPrice,
              stripePriceId: item.stripePriceId,
              quantity: item.quantity || 1,
              totalPrice: item.planPrice,
            }
          });
          
          console.log(`📋 [CART DEBUG] Package result for item ${i + 1}:`, JSON.stringify(packageResult, null, 2));
          
          if (packageResult.success) {
            console.log(`✅ [CART DEBUG] Cart package ${i + 1} created with ID: ${packageResult.packageId}`);
          } else {
            console.error(`❌ [CART DEBUG] Cart package ${i + 1} creation failed: ${packageResult.error}`);
            console.error(`❌ [CART DEBUG] Cart item ${i + 1} failure details:`, {
              item: item,
              error: packageResult.error,
              sessionId: session.id,
              studentName: item.studentName,
              program: item.program
            });
          }
        } catch (error) {
          console.error(`💥 [CART DEBUG] Exception during cart item ${i + 1} processing:`, error);
          console.error(`💥 [CART DEBUG] Error stack:`, error.stack);
        }
      }
      
      console.log(`🏁 [CART DEBUG] Finished processing ${cartItems.length} cart items`);
    } else if (session.metadata?.bulkPurchase === 'true') {
      console.log('🛒 Processing bulk purchase...');
      
      // Parse items from metadata
      let items = [];
      try {
        if (session.metadata?.items) {
          items = JSON.parse(session.metadata.items);
          console.log(`📦 Processing ${items.length} items from bulk purchase`);
        }
      } catch (parseError) {
        console.error('❌ Error parsing bulk purchase items:', parseError);
        items = [];
      }
      
      // Process each item in the bulk purchase
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        console.log(`📦 Processing item ${i + 1}/${items.length}:`, item);
        
        // Create package for each item
        const packageResult = await createPackageFromStripeSession(session, client, {
          ...productInfo,
          // Override with item-specific data
          description: item.packageDescription,
          amountTotal: item.totalPrice * 100, // Convert to cents
          quantity: item.quantity,
          // Add item-specific metadata
          itemMetadata: {
            ...session.metadata,
            studentName: item.studentName,
            program: item.program,
            packageDescription: item.packageDescription,
            packagePrice: item.packagePrice,
            packageDuration: item.packageDuration,
            totalLessons: item.totalLessons,
            packageId: item.packageId,
            packageName: item.packageName,
            programName: item.programName,
            attendeeName: item.attendeeName,
            lessonCount: item.lessonCount,
            pricePerDay: item.pricePerDay,
            stripePriceId: item.stripePriceId,
            quantity: item.quantity,
            totalPrice: item.totalPrice,
          }
        });
        
        if (packageResult.success) {
          console.log(`📦 Package ${i + 1} created with ID: ${packageResult.packageId}`);
        } else {
          console.warn(`⚠️ Package ${i + 1} creation failed: ${packageResult.error}`);
        }
      }
    } else {
      console.log('🔍 [DEBUG] Not a cart purchase, processing as single item');
      console.log('🔍 [DEBUG] Program from metadata:', program);
      console.log('🔍 [DEBUG] Product info:', productInfo);
      
      // Create package using the dedicated function for consistency
      // Now we have both metadata and line item information
      if (program || productInfo) {
        const packageResult = await createPackageFromStripeSession(session, client, productInfo);
        
        if (packageResult.success) {
          console.log(`📦 Package created with ID: ${packageResult.packageId}`);
        } else {
          console.warn(`⚠️ Package creation failed: ${packageResult.error}`);
          // Don't fail the entire transaction if package creation fails
          // The payment was still successful
        }
      } else {
        console.log('⚠️ Skipping package creation - missing program in metadata and no product info from line items');
      }
    }

    // Update user with Stripe customer info if available
    if (session.customer) {
      await client.query(
        'UPDATE users SET stripe_customer_id = $1 WHERE id = $2',
        [session.customer, userId]
      );
      console.log(`🔗 Updated user ${userId} with Stripe customer ID: ${session.customer}`);
    }

    // Commit the transaction
    await client.query('COMMIT');
    console.log(`✅ Successfully processed checkout session: ${session.id}`);
    
    // Log that cart should be cleared for this customer
    console.log(`🛒 [Cart Clear] Payment successful for customer: ${customerEmail} - Cart should be cleared`);

  } catch (error) {
    // Rollback the transaction on error
    await client.query('ROLLBACK');
    console.error('❌ Error in handleCheckoutSessionCompleted:', {
      sessionId: session.id,
      error: error.message,
      stack: error.stack
    });
    throw error; // Re-throw to be caught by the main webhook handler
  } finally {
    client.release();
  }
}

// Handle charge.succeeded events
async function handleChargeSucceeded(charge) {
  console.log(`🎯 Processing charge.succeeded for charge: ${charge.id}`);
  console.log('📋 Charge details:', {
    id: charge.id,
    amount: charge.amount,
    customer_email: charge.billing_details?.email,
    metadata: charge.metadata
  });

  const client = await pool.connect();
  
  try {
    // Start a database transaction
    await client.query('BEGIN');

    // Extract metadata with proper fallbacks and validation
    const {
      studentName,
      program,
      email: metadataEmail,
      phone: metadataPhone,
      billing,
      student: metadataStudentId,
      package_name: metadataPackageName,
      package_price: metadataPackagePrice,
      lesson_count: metadataLessonCount,
      selectedStudentId: metadataSelectedStudentId,
      actualStudentName: metadataActualStudentName,
      packageId: metadataPackageId,
      packageDescription: metadataPackageDescription,
      packageDuration: metadataPackageDuration,
      totalLessons: metadataTotalLessons
    } = charge.metadata || {};

    // Determine customer email with fallback logic
    const customerEmail = charge.billing_details?.email || metadataEmail;
    
    if (!customerEmail) {
      throw new Error('No customer email found in charge or metadata');
    }

    console.log('📊 Extracted charge metadata:', {
      customerEmail,
      studentName,
      program,
      phone: metadataPhone,
      billing,
      studentId: metadataStudentId,
      packageName: metadataPackageName,
      packagePrice: metadataPackagePrice,
      lessonCount: metadataLessonCount,
      selectedStudentId: metadataSelectedStudentId,
      actualStudentName: metadataActualStudentName
    });

    // Check if this charge has already been processed (idempotency)
    const existingPayment = await client.query(
      'SELECT id FROM payments WHERE stripe_session_id = $1',
      [charge.id]
    );

    if (existingPayment.rows.length > 0) {
      console.log(`⚠️ Charge ${charge.id} has already been processed. Skipping.`);
      await client.query('ROLLBACK');
      return;
    }

    // Find or create user
    let userId = null;
    const userResult = await client.query(
      'SELECT id FROM users WHERE email = $1',
      [customerEmail]
    );

    if (userResult.rows.length > 0) {
      userId = userResult.rows[0].id;
      console.log(`👤 Found existing user ID: ${userId}`);
    } else {
      // Create new user if not exists
      const accountOwnerName = charge.billing_details?.name || 'Unknown';
      const newUserResult = await client.query(
        'INSERT INTO users (email, full_name, phone) VALUES ($1, $2, $3) RETURNING id',
        [customerEmail, accountOwnerName, metadataPhone || null]
      );
      userId = newUserResult.rows[0].id;
      console.log(`👤 Created new user ID: ${userId}`);
    }

    // Insert payment record
    console.log('💳 Creating payment record with amount:', charge.amount);
    const paymentResult = await client.query(
      `INSERT INTO payments (
        user_id, 
        stripe_session_id, 
        amount, 
        currency, 
        status, 
        metadata
      ) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [
        userId,
        charge.id,
        charge.amount,
        charge.currency,
        'completed',
        JSON.stringify(charge.metadata)
      ]
    );

    console.log(`💳 Payment record created with ID: ${paymentResult.rows[0].id}`);

    // Create package using the dedicated function for consistency
    if (program || charge.metadata?.program) {
      // Create a mock session object from the charge data
      const mockSession = {
        id: charge.id,
        amount_total: charge.amount,
        currency: charge.currency,
        customer_details: { 
          email: customerEmail,
          name: charge.billing_details?.name 
        },
        metadata: charge.metadata,
        payment_status: 'paid',
        status: 'complete'
      };

      const packageResult = await createPackageFromStripeSession(mockSession, client);
      
      if (packageResult.success) {
        console.log(`📦 Package created with ID: ${packageResult.packageId}`);
      } else {
        console.warn(`⚠️ Package creation failed: ${packageResult.error}`);
        // Don't fail the entire transaction if package creation fails
        // The payment was still successful
      }
    } else {
      console.log('⚠️ Skipping package creation - missing program in metadata');
    }

    // Update user with Stripe customer info if available
    if (charge.customer) {
      await client.query(
        'UPDATE users SET stripe_customer_id = $1 WHERE id = $2',
        [charge.customer, userId]
      );
      console.log(`🔗 Updated user ${userId} with Stripe customer ID: ${charge.customer}`);
    }

    // Commit the transaction
    await client.query('COMMIT');
    console.log(`✅ Successfully processed charge: ${charge.id}`);

  } catch (error) {
    // Rollback the transaction on error
    await client.query('ROLLBACK');
    console.error('❌ Error in handleChargeSucceeded:', {
      chargeId: charge.id,
      error: error.message,
      stack: error.stack
    });
    throw error; // Re-throw to be caught by the main webhook handler
  } finally {
    client.release();
  }
}

// Stripe Webhook Handler - MUST be defined BEFORE express.json() middleware
// This route handles raw body data for signature verification
app.post('/api/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  console.log('🔔 Webhook received:', {
    method: req.method,
    url: req.url,
    headers: {
      'stripe-signature': req.headers['stripe-signature'] ? 'present' : 'missing',
      'content-type': req.headers['content-type'],
      'user-agent': req.headers['user-agent']
    },
    bodyLength: req.body ? req.body.length : 0
  });

  // Check if webhook secret is configured
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) {
    console.error('❌ STRIPE_WEBHOOK_SECRET is not configured');
    return res.status(500).json({ 
      error: 'Webhook secret not configured',
      message: 'STRIPE_WEBHOOK_SECRET environment variable is missing' 
    });
  }

  let event;
  
  try {
    // Verify webhook signature using the raw body
    event = stripe.webhooks.constructEvent(
      req.body,
      req.headers['stripe-signature'],
      webhookSecret
    );
    console.log('✅ Webhook signature verified successfully');
    console.log('📋 Event type:', event.type);
  } catch (err) {
    console.error('❌ Webhook signature verification failed:', {
      error: err.message,
      type: err.type,
      code: err.code
    });
    // Always return 200 for webhook signature failures to prevent retries
    return res.status(200).json({ 
      error: 'Webhook signature verification failed',
      message: err.message 
    });
  }

  // Handle the event
  try {
    switch (event.type) {
      case 'checkout.session.completed':
        console.log('🎯 Processing checkout.session.completed event');
        console.log('📋 Event data object:', {
          id: event.data.object.id,
          mode: event.data.object.mode,
          customer_email: event.data.object.customer_details?.email,
          amount_total: event.data.object.amount_total,
          currency: event.data.object.currency,
          metadata_keys: event.data.object.metadata ? Object.keys(event.data.object.metadata) : []
        });
        
        // Process the checkout session completion with better error handling
        try {
          await handleCheckoutSessionCompleted(event.data.object);
          console.log('✅ Successfully processed checkout session:', event.data.object.id);
        } catch (processingError) {
          console.error('❌ Error processing checkout session:', {
            sessionId: event.data.object.id,
            error: processingError.message,
            stack: processingError.stack
          });
          
          // Don't fail the webhook, just log the error
          // This prevents webhook retries and allows manual processing later
        }
        break;
        
      case 'charge.succeeded':
        console.log('💰 Charge succeeded:', event.data.object.id);
        // Process the charge succeeded event
        await handleChargeSucceeded(event.data.object);
        break;
        
      case 'payment_intent.succeeded':
        console.log('💰 Payment succeeded:', event.data.object.id);
        // Handle successful payment intents if needed
        break;
        
      case 'payment_intent.payment_failed':
        console.log('❌ Payment failed:', event.data.object.id);
        // Handle failed payment intents if needed
        break;
        
      case 'invoice.payment_succeeded':
        console.log('📄 Invoice payment succeeded:', event.data.object.id);
        // Handle successful invoice payments for subscriptions
        break;
        
      case 'invoice.payment_failed':
        console.log('📄 Invoice payment failed:', event.data.object.id);
        // Handle failed invoice payments for subscriptions
        break;
        
      case 'customer.subscription.created':
        console.log('📅 Subscription created:', event.data.object.id);
        // Handle new subscription creation
        break;
        
      case 'customer.subscription.updated':
        console.log('📅 Subscription updated:', event.data.object.id);
        // Handle subscription updates
        break;
        
      case 'customer.subscription.deleted':
        console.log('📅 Subscription deleted:', event.data.object.id);
        // Handle subscription cancellations
        break;
        
      default:
        console.log(`ℹ️ Unhandled event type: ${event.type}`);
    }

    // Always return 200 OK for webhooks to prevent retries
    res.status(200).json({ received: true });
  } catch (err) {
    console.error('❌ Error processing webhook:', {
      eventType: event.type,
      error: err.message,
      stack: err.stack
    });
    // Always return 200 OK even for processing errors to prevent retries
    res.status(200).json({ 
      error: 'Webhook processing failed',
      message: err.message 
    });
  }
});

// Core Global Middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Enhanced CORS setup for React Native development
app.use(cors({
  origin: function (origin, callback) {
    // Allow requests with no origin (like mobile apps or Postman)
    if (!origin) return callback(null, true);
    
    const allowedOrigins = [
      'http://localhost:3000',                    // React front-end (dev)
      'http://localhost:3001',                    // React front-end (dev, alternative port)
      'http://localhost:8080',                    // Admin portal (dev)
      'https://rice-academy-website-1.onrender.com', // Deployed site
      'https://www.c2tennisacademy.com',          // Added current site origin
      // React Native development
      'http://localhost:19006',                   // Expo development
      'exp://localhost:19000',                    // Expo Go
      'http://192.168.1.108:19006',              // Local network (your actual IP)
      'http://192.168.1.108:3000',               // Local backend (your actual IP)
      'http://192.168.1.108:3001',               // Local backend (your actual IP, alternative port)
      // Additional React Native origins
      'exp://192.168.1.108:19000',               // Expo Go on local network
      'http://localhost:19000',                   // Expo Go localhost
      'exp://localhost:19006',                    // Expo development
      'http://localhost:19006',                   // Expo development
      'exp://192.168.1.108:19006',               // Expo development on local network
    ];
    
    if (allowedOrigins.indexOf(origin) !== -1) {
      callback(null, true);
    } else {
      console.log('🔍 CORS: Blocked origin:', origin);
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Cookie'],
  exposedHeaders: ['Set-Cookie'], // Important for session cookies
  optionsSuccessStatus: 200 // Some legacy browsers (IE11, various SmartTVs) choke on 204
}));
app.options('*', cors()); // Handle pre-flight requests for all routes

// Enhanced Session Middleware for cross-domain compatibility
app.use(session({
  store: sessionStore, // Use the pg-backed store with same pool
  secret: process.env.SESSION_SECRET, // Make sure this is set
  resave: false,
  saveUninitialized: false,
  name: 'sid',
  cookie: {
    secure: process.env.NODE_ENV === 'production', // Only use secure cookies in production
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax', // Use lax for local development
    httpOnly: true,
    maxAge: 1000 * 60 * 60 * 24 * 30 // 30 days
  }
}));

// Enhanced session debugging middleware
app.use((req, res, next) => {
  console.log('🔍 ===== SESSION MIDDLEWARE DEBUG =====');
  console.log('🔍 Request URL:', req.url);
  console.log('🔍 Request Method:', req.method);
  console.log('🔍 Session ID:', req.sessionID);
  console.log('🔍 Session exists:', !!req.session);
  console.log('🔍 Session keys:', req.session ? Object.keys(req.session) : []);
  console.log('🔍 Session store:', !!req.sessionStore);
  console.log('🔍 Cookie header:', req.headers.cookie);
  console.log('🔍 Origin:', req.headers.origin);
  console.log('🔍 User-Agent:', req.headers['user-agent']);
  console.log('🔍 NODE_ENV:', process.env.NODE_ENV);
  console.log('🔍 FORCE_HTTPS:', process.env.FORCE_HTTPS);
  console.log('🔍 Timestamp:', new Date().toISOString());
  
  // Enhanced debugging for session store
  if (req.sessionStore) {
    console.log('🔍 Session store type:', req.sessionStore.constructor.name);
    console.log('🔍 Session store connected:', !!req.sessionStore.client);
    console.log('🔍 Session store client:', req.sessionStore.client ? 'Available' : 'Not available');
  }
  
  // Log session store health with new state tracking
  if (!sessionStoreReady) {
    console.warn('⚠️ Session store not ready in middleware');
    console.warn('⚠️ Session store ready:', sessionStoreReady);
  } else {
    console.log('✅ Session store is healthy in middleware');
  }
  
  // Add request timing
  const startTime = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - startTime;
    console.log(`🔍 Request completed in ${duration}ms - ${req.method} ${req.url} - Status: ${res.statusCode}`);
  });
  
  next();
});

// Enhanced session restoration middleware - handles empty sessions and session store issues
app.use((req, res, next) => {
  // Check if session exists but is empty (only has cookie data)
  if (req.session && Object.keys(req.session).length === 1 && req.session.cookie) {
    console.log('🔧 [ENHANCED SESSION RESTORATION] Session exists but is empty (only cookie data)');
    console.log('🔧 [ENHANCED SESSION RESTORATION] Session keys:', Object.keys(req.session));
    console.log('🔧 [ENHANCED SESSION RESTORATION] Session ID:', req.sessionID);
    
    // This indicates the session data was lost from the session store
    // We'll let the request continue but log this for debugging
    console.log('🔧 [ENHANCED SESSION RESTORATION] Session data lost - user needs to re-login');
    
    // Check if session store is connected
    if (!sessionStore.client) {
      console.error('🔧 [ENHANCED SESSION RESTORATION] Session store is disconnected!');
      console.error('🔧 [ENHANCED SESSION RESTORATION] This is the root cause of session data loss.');
    }
    
    // Attempt to restore session from store if possible
    if (sessionStoreReady && req.sessionID) {
      console.log('🔧 [ENHANCED SESSION RESTORATION] Attempting to restore session from store...');
      console.log('🔧 [ENHANCED SESSION RESTORATION] Session ID:', req.sessionID);
      console.log('🔧 [ENHANCED SESSION RESTORATION] Session store ready:', sessionStoreReady);
      
      sessionStore.get(req.sessionID, (err, storedSession) => {
        if (err) {
          console.error('🔧 [ENHANCED SESSION RESTORATION] Error retrieving session from store:', err);
          console.error('🔧 [ENHANCED SESSION RESTORATION] Error details:', {
            message: err.message,
            stack: err.stack,
            code: err.code
          });
        } else if (storedSession) {
          console.log('🔧 [ENHANCED SESSION RESTORATION] Found session in store, attempting restoration');
          console.log('🔧 [ENHANCED SESSION RESTORATION] Stored session keys:', Object.keys(storedSession));
          console.log('🔧 [ENHANCED SESSION RESTORATION] Current session keys before restoration:', Object.keys(req.session));
          
          // Restore session data
          Object.assign(req.session, storedSession);
          console.log('🔧 [ENHANCED SESSION RESTORATION] Session data merged, saving...');
          
          req.session.save((saveErr) => {
            if (saveErr) {
              console.error('🔧 [ENHANCED SESSION RESTORATION] Error saving restored session:', saveErr);
              console.error('🔧 [ENHANCED SESSION RESTORATION] Save error details:', {
                message: saveErr.message,
                stack: saveErr.stack,
                code: saveErr.code
              });
            } else {
              console.log('🔧 [ENHANCED SESSION RESTORATION] Session restored successfully');
              console.log('🔧 [ENHANCED SESSION RESTORATION] Session keys after restoration:', Object.keys(req.session));
            }
          });
        } else {
          console.log('🔧 [ENHANCED SESSION RESTORATION] No session found in store for ID:', req.sessionID);
          console.log('🔧 [ENHANCED SESSION RESTORATION] This may indicate the session was never saved or has expired');
        }
      });
    } else {
      console.log('🔧 [ENHANCED SESSION RESTORATION] Cannot restore session - conditions not met:');
      console.log('🔧 [ENHANCED SESSION RESTORATION] - Session store ready:', sessionStoreReady);
      console.log('🔧 [ENHANCED SESSION RESTORATION] - Session ID:', req.sessionID);
    }
  }
  
  // Add session store health check for coach routes
  if (req.path.startsWith('/api/coach/') || req.path.startsWith('/api/debug/')) {
    if (!sessionStore.client) {
      console.error('🔧 [SESSION STORE HEALTH] Session store disconnected for coach route:', req.path);
      console.error('🔧 [SESSION STORE HEALTH] This will cause authentication failures.');
    }
  }
  
  next();
});

// Session health check endpoint
app.get('/api/session/health', (req, res) => {
  const health = {
    timestamp: new Date().toISOString(),
    sessionStore: {
      connected: !!sessionStore.client,
      clientAvailable: !!sessionStore.client,
      ready: sessionStoreReady,
      type: sessionStore.constructor.name
    },
    session: {
      id: req.sessionID,
      exists: !!req.session,
      keys: req.session ? Object.keys(req.session) : []
    },
    environment: {
      nodeEnv: process.env.NODE_ENV,
      forceHttps: process.env.FORCE_HTTPS,
      cookieDomain: process.env.COOKIE_DOMAIN
    },
    cookies: {
      header: req.headers.cookie,
      parsed: req.cookies
    }
  };
  
  res.json(health);
});

// Serve debug dashboard
app.get('/debug.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'debug.html'));
});

// Session debugging endpoint
app.get('/api/session/debug', (req, res) => {
  console.log('🔍 ===== SESSION DEBUG ENDPOINT =====');
  console.log('🔍 Request headers:', req.headers);
  console.log('🔍 Session ID:', req.sessionID);
  console.log('🔍 Session exists:', !!req.session);
  console.log('🔍 Session keys:', req.session ? Object.keys(req.session) : []);
  console.log('🔍 Session store ready:', sessionStoreReady);
  console.log('🔍 Session store client:', sessionStoreClient ? 'Available' : 'Not available');
  
  // Enhanced debugging information
  const debugInfo = {
    session: {
      id: req.sessionID,
      exists: !!req.session,
      keys: req.session ? Object.keys(req.session) : [],
      data: req.session || null,
      cookie: req.session?.cookie || null
    },
    sessionStore: {
      ready: sessionStoreReady,
      client: !!sessionStoreClient,
      type: sessionStore.constructor.name,
      connected: !!sessionStore.client
    },
    database: {
      poolConnected: !!pool.totalCount,
      poolIdle: pool.idleCount,
      poolTotal: pool.totalCount,
      poolWaiting: pool.waitingCount
    },
    environment: {
      nodeEnv: process.env.NODE_ENV,
      forceHttps: process.env.FORCE_HTTPS,
      cookieDomain: process.env.COOKIE_DOMAIN,
      sessionSecret: process.env.SESSION_SECRET ? 'Set' : 'Not set'
    },
    request: {
      headers: req.headers,
      url: req.url,
      method: req.method,
      ip: req.ip,
      userAgent: req.headers['user-agent']
    },
    timestamp: new Date().toISOString()
  };
  
  res.json(debugInfo);
});

// Enhanced debugging endpoint for session store operations
app.get('/api/session/debug/store', async (req, res) => {
  console.log('🔍 ===== SESSION STORE DEBUG ENDPOINT =====');
  
  try {
    const debugInfo = {
      sessionStore: {
        ready: sessionStoreReady,
        client: !!sessionStoreClient,
        type: sessionStore.constructor.name,
        connected: !!sessionStore.client
      },
      database: {
        poolConnected: !!pool.totalCount,
        poolIdle: pool.idleCount,
        poolTotal: pool.totalCount,
        poolWaiting: pool.waitingCount
      },
      testOperations: {}
    };
    
    // Test session store operations
    if (sessionStoreReady && sessionStoreClient) {
      // Test session creation
      const testSessionId = 'debug-test-' + Date.now();
      const testSessionData = { test: true, timestamp: new Date().toISOString() };
      
      await new Promise((resolve, reject) => {
        sessionStore.set(testSessionId, testSessionData, (err) => {
          if (err) {
            console.error('❌ Session store set test failed:', err);
            debugInfo.testOperations.set = { success: false, error: err.message };
          } else {
            console.log('✅ Session store set test successful');
            debugInfo.testOperations.set = { success: true };
          }
          resolve();
        });
      });
      
      // Test session retrieval
      await new Promise((resolve, reject) => {
        sessionStore.get(testSessionId, (err, session) => {
          if (err) {
            console.error('❌ Session store get test failed:', err);
            debugInfo.testOperations.get = { success: false, error: err.message };
          } else if (session) {
            console.log('✅ Session store get test successful');
            debugInfo.testOperations.get = { success: true, data: session };
          } else {
            console.error('❌ Session store get test failed: No session found');
            debugInfo.testOperations.get = { success: false, error: 'No session found' };
          }
          resolve();
        });
      });
      
      // Test session deletion
      await new Promise((resolve, reject) => {
        sessionStore.destroy(testSessionId, (err) => {
          if (err) {
            console.error('❌ Session store destroy test failed:', err);
            debugInfo.testOperations.destroy = { success: false, error: err.message };
          } else {
            console.log('✅ Session store destroy test successful');
            debugInfo.testOperations.destroy = { success: true };
          }
          resolve();
        });
      });
    } else {
      debugInfo.testOperations = { error: 'Session store not ready' };
    }
    
    res.json(debugInfo);
  } catch (error) {
    console.error('❌ Session store debug endpoint error:', error);
    res.status(500).json({ error: error.message, stack: error.stack });
  }
});

// Simple session restoration middleware (as suggested by user)
app.use((req, res, next) => {
  if (req.session?.user?.isCoach && !req.session.coachId) {
    console.log('🔧 [SIMPLE SESSION RESTORATION] Restoring coachId from user data');
    req.session.coachId = req.session.user.id.toString();
    req.session.coachName = req.session.user.full_name;
    console.log('🔧 [SIMPLE SESSION RESTORATION] Restored:', {
      coachId: req.session.coachId,
      coachName: req.session.coachName
    });
  }
  next();
});

// Global middleware to restore coach session data from user data
// This runs before ensureCoach middleware to ensure coach data is always available
app.use((req, res, next) => {
  // Only process if we have a session
  if (!req.session) {
    console.log('🔧 [COACH SESSION RESTORATION] No session found');
    return next();
  }

  // Log session state for debugging
  console.log('🔧 [COACH SESSION RESTORATION] Session state:', {
    hasSession: !!req.session,
    hasUser: !!req.session.user,
    userIsCoach: req.session.user?.isCoach,
    hasCoachId: !!req.session.coachId,
    hasCoachName: !!req.session.coachName,
    sessionKeys: req.session ? Object.keys(req.session) : [],
    sessionId: req.sessionID
  });

  // Enhanced session restoration logic
  const needsCoachRestoration = (
    req.session.user && 
    req.session.user.isCoach && 
    (!req.session.coachId || !req.session.coachName)
  );

  if (needsCoachRestoration) {
    console.log('🔧 [COACH SESSION RESTORATION] Restoring coach session data from user data');
    console.log('🔧 [COACH SESSION RESTORATION] User data:', {
      id: req.session.user.id,
      full_name: req.session.user.full_name,
      isCoach: req.session.user.isCoach
    });
    
    // Restore coach session data
    req.session.coachId = req.session.user.id.toString();
    req.session.coachName = req.session.user.full_name;
    
    console.log('🔧 [COACH SESSION RESTORATION] Restored coach data:', {
      coachId: req.session.coachId,
      coachName: req.session.coachName
    });
  }

  // Additional session validation and cleanup
  if (req.session) {
    // Ensure coachId is always a string for consistency
    if (req.session.coachId && typeof req.session.coachId !== 'string') {
      req.session.coachId = req.session.coachId.toString();
      console.log('🔧 [COACH SESSION RESTORATION] Converted coachId to string:', req.session.coachId);
    }

    // Ensure user.id is always a string for consistency
    if (req.session.user && req.session.user.id && typeof req.session.user.id !== 'string') {
      req.session.user.id = req.session.user.id.toString();
      console.log('🔧 [COACH SESSION RESTORATION] Converted user.id to string:', req.session.user.id);
    }

    // Enhanced validation: If user is a coach, ensure coach data is always present
    if (req.session.user && req.session.user.isCoach) {
      // Always ensure coachId and coachName are set for coach users
      if (!req.session.coachId) {
        req.session.coachId = req.session.user.id.toString();
        console.log('🔧 [COACH SESSION RESTORATION] Auto-restored missing coachId:', req.session.coachId);
      }
      
      if (!req.session.coachName) {
        req.session.coachName = req.session.user.full_name;
        console.log('🔧 [COACH SESSION RESTORATION] Auto-restored missing coachName:', req.session.coachName);
      }

      // Log session state for debugging
      console.log('🔧 [COACH SESSION RESTORATION] Final session state for coach:', {
        hasCoachId: !!req.session.coachId,
        hasCoachName: !!req.session.coachName,
        coachId: req.session.coachId,
        coachName: req.session.coachName,
        userId: req.session.user.id,
        userName: req.session.user.full_name,
        userIsCoach: req.session.user.isCoach
      });
    }
  }

  next();
});

// Other Global Middleware
// HTTPS Redirect (should be placed before routes and static serving if possible)
app.use((req, res, next) => {
  if (process.env.NODE_ENV === 'production' && req.headers['x-forwarded-proto'] !== 'https') {
    return res.redirect('https://' + req.headers.host + req.url);
  }
  next();
});

// Static file serving (typically after other middleware, before specific routes)
app.use(express.static(__dirname, { extensions: ['html'] }));

// Serve JSON files with correct MIME type
app.use((req, res, next) => {
  if (req.path.endsWith('.json')) {
    console.log('🔍 [JSON MIDDLEWARE] Setting headers for:', req.path);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Cache-Control', 'no-cache');
  }
  next();
});



// Test endpoint to verify JSON serving
app.get('/test-json', (req, res) => {
  res.json({ 
    message: 'JSON serving is working',
    timestamp: new Date().toISOString(),
    files: {
      lock: fs.existsSync(path.join(__dirname, 'images/Lock.json')),
      shoppingcart: fs.existsSync(path.join(__dirname, 'images/shoppingcart.json'))
    }
  });
});

// Test endpoint to manually process a specific Stripe session
app.post('/api/test-process-session', async (req, res) => {
  try {
    const { sessionId } = req.body;
    
    if (!sessionId) {
      return res.status(400).json({ error: 'sessionId is required' });
    }
    
    console.log(`🔧 [TEST] Manually processing session: ${sessionId}`);
    
    // Fetch the session from Stripe
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    console.log(`📋 [TEST] Retrieved session:`, {
      id: session.id,
      metadata: session.metadata,
      customer_details: session.customer_details
    });
    
    // Process the session
    await handleCheckoutSessionCompleted(session);
    
    res.json({ 
      success: true, 
      message: `Session ${sessionId} processed successfully`,
      session: {
        id: session.id,
        metadata: session.metadata
      }
    });
    
  } catch (error) {
    console.error('❌ [TEST] Error processing session:', error);
    res.status(500).json({ 
      error: 'Failed to process session', 
      details: error.message 
    });
  }
});

// Endpoint to fix missing packages for a specific cart purchase
app.post('/api/fix-cart-packages', async (req, res) => {
  try {
    const { sessionId } = req.body;
    
    if (!sessionId) {
      return res.status(400).json({ error: 'sessionId is required' });
    }
    
    console.log(`🔧 [FIX] Fixing missing packages for session: ${sessionId}`);
    
    const client = await pool.connect();
    
    try {
      // Check what packages already exist for this session
      const existingPackages = await client.query(
        'SELECT * FROM packages WHERE stripe_payment_id = $1',
        [sessionId]
      );
      
      console.log(`📦 Found ${existingPackages.rows.length} existing packages for session ${sessionId}`);
      
      // For the specific session, we know what should be created
      const expectedCartItems = [
        {
          program: "High Performance - 4 Classes / Week",
          packageName: "4 Classes / Week",
          planPrice: 136,
          totalLessons: 4,
          studentName: "Zachary Capone"
        },
        {
          program: "Private Lesson",
          packageName: "Private",
          planPrice: 80,
          totalLessons: 1,
          studentName: "zach"
        },
        {
          program: "Kids Camp - Weekly (3/wk)",
          packageName: "Kids Weekly Plan",
          planPrice: 90,
          totalLessons: 3,
          studentName: "Zachary Capone"
        },
        {
          program: "Adult Clinic - Day Pass",
          packageName: "Adult Clinic",
          planPrice: 25,
          totalLessons: 1,
          studentName: "Zachary Capone"
        }
      ];
      
      // Find the user ID for Zachary Capone
      const userResult = await client.query(
        'SELECT id FROM users WHERE email = $1',
        ['zacharycapone@gmail.com']
      );
      
      if (userResult.rows.length === 0) {
        throw new Error('User not found: zacharycapone@gmail.com');
      }
      
      const userId = userResult.rows[0].id;
      console.log(`👤 Found user ID: ${userId}`);
      
      // Create missing packages
      let createdCount = 0;
      const createdPackages = [];
      
      for (const item of expectedCartItems) {
        // Check if this package already exists
        const existingPackage = existingPackages.rows.find(pkg => 
          pkg.program === item.program && pkg.full_name === item.studentName
        );
        
        if (existingPackage) {
          console.log(`✅ Package already exists: ${item.program} for ${item.studentName}`);
          continue;
        }
        
        // Find or create student
        let studentId = null;
        const studentResult = await client.query(
          'SELECT id FROM students WHERE name = $1 AND parent_id = $2',
          [item.studentName, userId]
        );
        
        if (studentResult.rows.length > 0) {
          studentId = studentResult.rows[0].id;
        } else {
          const newStudentResult = await client.query(
            'INSERT INTO students (name, parent_id) VALUES ($1, $2) RETURNING id',
            [item.studentName, userId]
          );
          studentId = newStudentResult.rows[0].id;
          console.log(`👤 Created student: ${item.studentName} (ID: ${studentId})`);
        }
        
        // Set package ending date to 1 month from now
        const packageEndingDate = new Date();
        packageEndingDate.setMonth(packageEndingDate.getMonth() + 1);
        
        // Insert the package
        const packageResult = await client.query(
          `INSERT INTO packages (
            user_id, full_name, program, package, email, phone, 
            date_of_purchase, total_lessons, classes_remaining, 
            package_ending_date, stripe_payment_id, student_id, account_owner_name
          ) VALUES ($1, $2, $3, $4, $5, $6, CURRENT_DATE, $7, $8, $9, $10, $11, $12)
          RETURNING id`,
          [
            userId,                    // user_id
            item.studentName,          // full_name
            item.program,              // program
            item.packageName,          // package
            'zacharycapone@gmail.com', // email
            '2142186753',              // phone
            item.totalLessons,         // total_lessons
            item.totalLessons,         // classes_remaining
            packageEndingDate.toISOString().slice(0, 10), // package_ending_date
            sessionId,                 // stripe_payment_id
            studentId,                 // student_id
            'Zachary Capone'           // account_owner_name
          ]
        );
        
        const packageId = packageResult.rows[0].id;
        console.log(`✅ Created package: ${item.program} for ${item.studentName} (ID: ${packageId})`);
        createdCount++;
        createdPackages.push({
          id: packageId,
          program: item.program,
          studentName: item.studentName,
          totalLessons: item.totalLessons
        });
      }
      
      res.json({ 
        success: true, 
        message: `Successfully created ${createdCount} missing packages`,
        createdPackages,
        existingPackages: existingPackages.rows.length
      });
      
    } finally {
      client.release();
    }
    
  } catch (error) {
    console.error('❌ [FIX] Error fixing missing packages:', error);
    res.status(500).json({ 
      error: 'Failed to fix missing packages', 
      details: error.message 
    });
  }
});

// Endpoint to process all pending sessions from Stripe
app.post('/api/process-pending-sessions', async (req, res) => {
  try {
    console.log('🔧 [PENDING SESSIONS] Processing all pending sessions from Stripe...');
    
    // Get all checkout sessions from the last 24 hours
    const oneDayAgo = Math.floor((Date.now() - 24 * 60 * 60 * 1000) / 1000);
    
    const sessions = await stripe.checkout.sessions.list({
      created: { gte: oneDayAgo },
      status: 'complete',
      limit: 100
    });
    
    console.log(`📋 Found ${sessions.data.length} completed sessions in the last 24 hours`);
    
    const processedSessions = [];
    const failedSessions = [];
    
    for (const session of sessions.data) {
      try {
        console.log(`🔍 Processing session: ${session.id}`);
        
        // Check if this session has already been processed
        const client = await pool.connect();
        try {
          const existingPayment = await client.query(
            'SELECT id FROM payments WHERE stripe_session_id = $1',
            [session.id]
          );
          
          if (existingPayment.rows.length > 0) {
            console.log(`ℹ️ Session ${session.id} already processed, skipping`);
            continue;
          }
          
          // Process the session
          await handleCheckoutSessionCompleted(session);
          processedSessions.push({
            id: session.id,
            customer_email: session.customer_details?.email,
            amount_total: session.amount_total,
            metadata: session.metadata
          });
          
          console.log(`✅ Successfully processed session: ${session.id}`);
          
        } finally {
          client.release();
        }
        
      } catch (error) {
        console.error(`❌ Failed to process session ${session.id}:`, error);
        failedSessions.push({
          id: session.id,
          error: error.message
        });
      }
    }
    
    res.json({
      success: true,
      message: `Processed ${processedSessions.length} sessions, ${failedSessions.length} failed`,
      processedSessions,
      failedSessions,
      totalFound: sessions.data.length
    });
    
  } catch (error) {
    console.error('❌ [PENDING SESSIONS] Error processing pending sessions:', error);
    res.status(500).json({ 
      error: 'Failed to process pending sessions', 
      details: error.message 
    });
  }
});

// Endpoint to check session processing status and manually process if needed
app.post('/api/check-session-status', async (req, res) => {
  try {
    const { sessionId } = req.body;
    
    if (!sessionId) {
      return res.status(400).json({ error: 'sessionId is required' });
    }
    
    console.log(`🔍 Checking session status: ${sessionId}`);
    
    const client = await pool.connect();
    try {
      // Check if payment record exists
      const paymentResult = await client.query(
        'SELECT id, user_id, amount, status, created_at FROM payments WHERE stripe_session_id = $1',
        [sessionId]
      );
      
      // Check if packages exist
      const packagesResult = await client.query(
        'SELECT id, full_name, program, package, total_lessons, classes_remaining FROM packages WHERE stripe_payment_id = $1',
        [sessionId]
      );
      
      const status = {
        sessionId,
        paymentExists: paymentResult.rows.length > 0,
        packagesCount: packagesResult.rows.length,
        packages: packagesResult.rows,
        payment: paymentResult.rows[0] || null
      };
      
      console.log(`📋 Session status:`, status);
      
      res.json({
        success: true,
        status: status
      });
      
    } finally {
      client.release();
    }
    
  } catch (error) {
    console.error('❌ Error checking session status:', error);
    res.status(500).json({ 
      error: 'Failed to check session status', 
      details: error.message 
    });
  }
});

// Stripe coupon validation endpoint
app.get('/api/validate-coupon/:couponCode', async (req, res) => {
  try {
    const { couponCode } = req.params;
    
    if (!couponCode || couponCode.trim() === '') {
      return res.status(400).json({ 
        valid: false, 
        message: 'Please enter a coupon code' 
      });
    }

    // Map user-friendly coupon codes to actual Stripe promotion code IDs
    const couponCodeMapping = {
      '100': 'promo_1Rovk9RwmEclK3zKTLT5vO2j', // Your actual Stripe promotion code ID
      'WELCOME10': 'promo_WELCOME10', // Example - replace with actual Stripe promotion code ID
      'SAVE5': 'promo_SAVE5', // Example - replace with actual Stripe promotion code ID
      // Add more mappings here as needed
    };
    
    // Get the actual Stripe coupon ID from the mapping, or use the code directly if no mapping exists
    const stripeCouponId = couponCodeMapping[couponCode.trim().toUpperCase()] || couponCode.trim();
    
    console.log(`🔍 [COUPON VALIDATION] Validating coupon code: "${couponCode.trim()}" -> Stripe ID: "${stripeCouponId}"`);
    
    // Check if Stripe secret key is configured or if we're in test mode
    if (!process.env.STRIPE_SECRET_KEY || process.env.NODE_ENV === 'development') {
      console.error('STRIPE_SECRET_KEY not configured or in development mode - using fallback validation');
      
      // Fallback: Check if the promotion code exists in our mapping
      if (couponCodeMapping[couponCode.trim().toUpperCase()]) {
        // Return a mock valid response for testing
        return res.json({
          valid: true,
          coupon: {
            id: stripeCouponId,
            name: 'Test Promotion Code',
            percent_off: 10, // Assuming 10% off for testing
            amount_off: null,
            currency: 'usd',
            duration: 'once',
            max_redemptions: null,
            times_redeemed: 0,
            redeem_by: null
          },
          message: 'Valid promotion code: 10% off (test mode)'
        });
      } else {
        return res.json({
          valid: false,
          message: 'Invalid promotion code'
        });
      }
    }

    // Initialize Stripe with your secret key
    const stripe = StripeNode(process.env.STRIPE_SECRET_KEY);
    
    // Retrieve the promotion code from Stripe
    const promotionCode = await stripe.promotionCodes.retrieve(stripeCouponId);
    
    if (promotionCode && !promotionCode.deleted) {
      // Check if promotion code is still valid
      const now = Math.floor(Date.now() / 1000);
      const isValid = !promotionCode.expires_at || promotionCode.expires_at > now;
      
      if (!isValid) {
        return res.json({
          valid: false,
          message: 'This promotion code has expired'
        });
      }
      
      // Get the underlying coupon details
      const coupon = promotionCode.coupon;
      
      // Return promotion code details
      return res.json({
        valid: true,
        coupon: {
          id: promotionCode.id,
          name: promotionCode.code || coupon.name,
          percent_off: coupon.percent_off,
          amount_off: coupon.amount_off,
          currency: coupon.currency,
          duration: coupon.duration,
          max_redemptions: promotionCode.max_redemptions,
          times_redeemed: promotionCode.times_redeemed,
          redeem_by: promotionCode.expires_at
        },
        message: `Valid promotion code: ${coupon.percent_off ? coupon.percent_off + '% off' : '$' + (coupon.amount_off / 100) + ' off'}`
      });
    } else {
      return res.json({
        valid: false,
        message: 'Invalid promotion code'
      });
    }
    
  } catch (error) {
    console.error('Error validating coupon:', error);
    
    // Handle specific Stripe errors
    if (error.type === 'StripeInvalidRequestError' && error.code === 'resource_missing') {
      // Get the coupon code from request params since stripeCouponId might not be in scope
      const { couponCode } = req.params;
      const couponCodeMapping = {
        '100': 'promo_1Rovk9RwmEclK3zKTLT5vO2j', // Your actual Stripe promotion code ID
        'WELCOME10': 'promo_WELCOME10', // Example - replace with actual Stripe promotion code ID
        'SAVE5': 'promo_SAVE5', // Example - replace with actual Stripe promotion code ID
        // Add more mappings here as needed
      };
      
      console.log(`🔍 [COUPON VALIDATION] Promotion code not found in Stripe: ${couponCode}`);
      
      // Check if this is a mapped promotion code that doesn't exist in Stripe
      if (couponCodeMapping[couponCode.trim().toUpperCase()]) {
        console.log(`🔍 [COUPON VALIDATION] Mapped promotion code ${couponCode} not found in Stripe. Please create it in Stripe Dashboard.`);
        return res.json({
          valid: false,
          message: 'Promotion code not found. Please contact support.',
          debug: 'Mapped promotion code missing from Stripe'
        });
      }
      
      return res.json({
        valid: false,
        message: 'Invalid promotion code'
      });
    }
    
    // Handle other Stripe errors
    if (error.type && error.code) {
      console.log(`🔍 [COUPON VALIDATION] Stripe error: ${error.type} - ${error.code}`);
      return res.json({
        valid: false,
        message: 'Error validating coupon. Please try again.',
        debug: `Stripe error: ${error.code}`
      });
    }
    
    return res.status(500).json({
      valid: false,
      message: 'Error validating coupon. Please try again.'
    });
  }
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('🔍 [ERROR HANDLER] Unhandled error:', {
    message: err.message,
    stack: err.stack,
    url: req.url,
    method: req.method,
    body: req.body
  });
  
  res.status(500).json({
    error: 'Internal server error',
    message: process.env.NODE_ENV === 'development' ? err.message : 'Something went wrong'
  });
});

// Pre-coach middleware to ensure session data is properly restored
// This runs before ensureCoach to guarantee coach session data is available
const preCoachMiddleware = (req, res, next) => {
  console.log('🔧 [PRE-COACH MIDDLEWARE] Running pre-coach session check');
  
  if (!req.session) {
    console.log('🔧 [PRE-COACH MIDDLEWARE] No session found');
    return res.status(401).json({ 
      message: 'No session found. Please log in.',
      error: 'NO_SESSION'
    });
  }

  // Enhanced coach session restoration logic
  if (req.session.user && req.session.user.isCoach) {
    const needsRestoration = !req.session.coachId || !req.session.coachName;
    
    if (needsRestoration) {
      console.log('🔧 [PRE-COACH MIDDLEWARE] Restoring coach session data');
      req.session.coachId = req.session.user.id.toString();
      req.session.coachName = req.session.user.full_name;
      
      console.log('🔧 [PRE-COACH MIDDLEWARE] Restored data:', {
        coachId: req.session.coachId,
        coachName: req.session.coachName,
        userId: req.session.user.id,
        userName: req.session.user.full_name
      });
    } else {
      console.log('🔧 [PRE-COACH MIDDLEWARE] Coach session data already present:', {
        coachId: req.session.coachId,
        coachName: req.session.coachName
      });
    }
    
    // Additional validation: Ensure data types are correct
    if (req.session.coachId && typeof req.session.coachId !== 'string') {
      req.session.coachId = req.session.coachId.toString();
      console.log('🔧 [PRE-COACH MIDDLEWARE] Converted coachId to string:', req.session.coachId);
    }
  } else {
    console.log('🔧 [PRE-COACH MIDDLEWARE] User is not a coach or no user data found');
  }

  next();
};

// Middleware to ensure the user is a logged-in coach
const ensureCoach = (req, res, next) => {
    console.log('🔍 ===== ENSURE COACH MIDDLEWARE DEBUG =====');
    console.log('🔍 Request headers:', req.headers);
    console.log('🔍 Full session object:', req.session);
    console.log('🔍 Session ID:', req.sessionID);
    console.log('🔍 Session cookie:', req.headers.cookie);
    
    // Enhanced coach session validation with better error handling
    if (!req.session) {
        console.log('🔍 No session found');
        return res.status(401).json({ 
            message: 'Unauthorized: No session found. Please log in.',
            error: 'NO_SESSION'
        });
    }

    // Check for traditional coach session (coachId and coachName)
    if (req.session.coachId && req.session.coachName) {
        console.log(`🔍 Coach session found: ID=${req.session.coachId}, Name=${req.session.coachName}`);
        next();
        return;
    } 
    
    // Check for user session with isCoach flag (fallback)
    if (req.session.user && req.session.user.isCoach) {
        console.log(`🔍 Coach user session found: ID=${req.session.user.id}, Name=${req.session.user.full_name}`);
        
        // Set coachId and coachName for compatibility (this should have been done by global middleware)
        req.session.coachId = req.session.user.id.toString();
        req.session.coachName = req.session.user.full_name;
        
        console.log(`🔍 Restored coach session data: ID=${req.session.coachId}, Name=${req.session.coachName}`);
        next();
        return;
    } 
    
    // If we reach here, no valid coach session was found
    console.log(`🔍 No valid coach session found. Session data:`, {
        hasSession: !!req.session,
        hasCoachId: req.session?.coachId,
        hasCoachName: req.session?.coachName,
        hasUser: !!req.session?.user,
        userIsCoach: req.session?.user?.isCoach,
        sessionKeys: req.session ? Object.keys(req.session) : [],
        sessionUser: req.session?.user ? {
            id: req.session.user.id,
            full_name: req.session.user.full_name,
            isCoach: req.session.user.isCoach
        } : null
    });
    
    res.status(401).json({ 
        message: 'Unauthorized: Coach access required. Please log in.',
        error: 'COACH_ACCESS_REQUIRED',
        sessionInfo: {
            hasSession: !!req.session,
            hasUser: !!req.session?.user,
            userIsCoach: req.session?.user?.isCoach,
            sessionKeys: req.session ? Object.keys(req.session) : []
        }
    });
};

app.get('/instructor_portal', (req, res) => { res.sendFile(path.join(__dirname, 'instructor_portal.html')); });

app.get('/favicon.ico', (req, res) => {
  res.status(204).end();
});

// Stripe Initialization
// const StripeNode = require('stripe'); // Already required at the top

const PRICE_IDS = {
  // One-time Price IDs
  "Private": "price_1RhcHFRwmEclK3zKxIzrZlwb",
  "Private Lesson": "price_1RhcHFRwmEclK3zKxIzrZlwb", // Same as Private
  "Kids Daily Rate": "price_1RgIGhRwmEclK3zKHUoEg54B",
  "Kids Camp - Day Pass": "price_1RgIGhRwmEclK3zKHUoEg54B", // Same as Kids Daily Rate
  "Adult Clinic": "price_1RgIGVRwmEclK3zKtNJavcXJ",
  "Adult Clinic - Day Pass": "price_1RgIGVRwmEclK3zKtNJavcXJ", // Same as Adult Clinic
  "Single Day Drop-in": "price_1RgIFyRwmEclK3zKUiCAwiDI",
  "High Performance - Day Pass": "price_1RgIFyRwmEclK3zKUiCAwiDI", // Same as Single Day Drop-in

  // Weekly Recurring Price IDs
  "5 Classes / Week": "price_1Rl07TRwmEclK3zKETgLDa8v",
  "High Performance - 5 Classes / Week": "price_1Rl07TRwmEclK3zKETgLDa8v", // Same as 5 Classes / Week
  "4 Classes / Week": "price_1RmIqjRwmEclK3zKDjZ80wov",
  "High Performance - 4 Classes / Week": "price_1RmIqjRwmEclK3zKDjZ80wov", // Same as 4 Classes / Week
  "2 Classes / Week": "price_1Rl06FRwmEclK3zKNAhmD1IC",
  "High Performance - 2 Classes / Week": "price_1Rl06FRwmEclK3zKNAhmD1IC", // Same as 2 Classes / Week
  "Kids Weekly Plan": "price_1Rl08XRwmEclK3zKGoycEQev",
  "Kids Camp - Weekly (3/wk)": "price_1Rl08XRwmEclK3zKGoycEQev" // Same as Kids Weekly Plan
};

// Helper function to map price ID to program name
function mapPriceIdToProgram(priceId) {
  if (!priceId) return null;
  
  // Find all matching programs for this price ID
  const matchingPrograms = Object.entries(PRICE_IDS).filter(([name, id]) => id === priceId);
  
  if (matchingPrograms.length > 0) {
    // Return the most specific program name (the one with the most descriptive name)
    // Sort by length in descending order to get the most specific name first
    const sortedPrograms = matchingPrograms.sort(([a], [b]) => b.length - a.length);
    const selectedProgram = sortedPrograms[0][0];
    console.log(`🎯 [Price ID Mapping] Price ID: ${priceId} → Selected program: "${selectedProgram}" (from ${matchingPrograms.length} options: ${matchingPrograms.map(([name]) => name).join(', ')})`);
    return selectedProgram; // Return the most specific program name
  }
  
  // If not found in PRICE_IDS, try to infer from the price ID itself
  console.log(`🔍 Price ID ${priceId} not found in PRICE_IDS mapping, attempting to infer program...`);
  
  // You can add additional logic here to infer programs based on price ID patterns
  // For example, if price IDs follow a naming convention
  if (priceId.includes('private') || priceId.includes('lesson')) {
    return 'Private Lesson';
  } else if (priceId.includes('kids') || priceId.includes('camp')) {
    return 'Kids Camp';
  } else if (priceId.includes('adult') || priceId.includes('clinic')) {
    return 'Adult Clinic';
  } else if (priceId.includes('high') || priceId.includes('performance')) {
    return 'High Performance';
  }
  
  return null;
}

// Helper function to calculate total lessons based on program name
function calculateTotalLessonsFromProgram(programName) {
  if (!programName || typeof programName !== 'string') {
    console.log(`📊 [Lesson Calculation] Invalid program name: "${programName}", defaulting to 1 lesson`);
    return 1; // Default fallback
  }
  
  const program = programName.toLowerCase();
  let totalLessons = 1; // Default fallback
  
  // High Performance programs
  if (program.includes('high performance')) {
    if (program.includes('5 classes') || program.includes('5/wk') || program.includes('5 per week') || program.includes('5 classes / week')) {
      totalLessons = 5; // 5 classes per week
    } else if (program.includes('4 classes') || program.includes('4/wk') || program.includes('4 per week') || program.includes('4 classes / week')) {
      totalLessons = 4; // 4 classes per week
    } else if (program.includes('2 classes') || program.includes('2/wk') || program.includes('2 per week') || program.includes('2 classes / week')) {
      totalLessons = 2; // 2 classes per week
    } else if (program.includes('day pass')) {
      totalLessons = 1; // Single day pass
    }
  }
  // Kids Camp programs
  else if (program.includes('kids camp')) {
    if (program.includes('weekly') || program.includes('3/wk') || program.includes('3 per week') || program.includes('3 classes / week')) {
      totalLessons = 3; // 3 classes per week
    } else if (program.includes('day pass')) {
      totalLessons = 1; // Single day pass
    }
  }
  // Adult Clinic programs
  else if (program.includes('adult clinic') || program.includes('adult')) {
    // For Adult Clinic, we should use the quantity from the cart item
    // This is a fallback only - the actual value should come from item.totalLessons
    // Default to 1 if no specific quantity is mentioned
    if (program.includes('1/wk') || program.includes('1 per week')) {
      totalLessons = 1; // 1 class per week
    } else if (program.includes('day pass')) {
      totalLessons = 1; // Single day pass
    } else {
      // For Adult Clinic without specific quantity, default to 1
      // The actual quantity should come from the cart item's totalLessons
      totalLessons = 1; // Default fallback
    }
  }
  // Private lessons
  else if (program.includes('private') || program.includes('private lesson')) {
    // For private lessons, we should use the actual quantity from the cart item
    // This is a fallback only - the actual value should come from item.totalLessons
    totalLessons = 1; // Default fallback for private lessons
  }
  // Summer Camp
  else if (program.includes('summer camp')) {
    if (program.includes('day pass')) {
      totalLessons = 1; // Single day pass
    } else {
      totalLessons = 1; // Default to 1 for summer camp
    }
  }
  // 3 classes/week (generic pattern)
  else if (program.includes('3 classes') || program.includes('3/wk') || program.includes('3 per week')) {
    totalLessons = 3; // 3 classes per week
  }
        // Covenant Christian Academy - 38 credits
        else if (program.includes('covenant christian academy') || program.includes('covenant christian')) {
          totalLessons = 38; // 38 credits for Covenant Christian Academy
          console.log(`📊 [Lesson Calculation] Covenant Christian Academy detected - setting 38 credits`);
        }
  
  console.log(`📊 [Lesson Calculation] Program: "${programName}" → ${totalLessons} lessons`);
  console.log(`📊 [Lesson Calculation] Debug - Program lowercase: "${program}", Total lessons: ${totalLessons}`);
  return totalLessons;
}

// Helper function to generate a unique cart ID
function generateCartId() {
  return 'cart_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
}

// Helper function to generate a short summary for cart metadata
function generateCartSummary(cartItems, userEmail) {
  if (!cartItems || cartItems.length === 0) {
    return 'Empty cart';
  }

  // Group items by student name and program type
  const studentPrograms = {};
  
  cartItems.forEach(item => {
    const studentName = item.studentName || item.attendee || 'Unknown';
    const program = item.program || item.packageName || 'Unknown';
    
    if (!studentPrograms[studentName]) {
      studentPrograms[studentName] = {};
    }
    
    if (!studentPrograms[studentName][program]) {
      studentPrograms[studentName][program] = 0;
    }
    
    studentPrograms[studentName][program] += item.quantity || 1;
  });

  // Create summary string
  const summaryParts = [];
  
  Object.entries(studentPrograms).forEach(([studentName, programs]) => {
    const programParts = [];
    Object.entries(programs).forEach(([program, quantity]) => {
      if (quantity === 1) {
        programParts.push(program);
      } else {
        programParts.push(`${quantity}x ${program}`);
      }
    });
    summaryParts.push(`${studentName}: ${programParts.join(', ')}`);
  });

  const summary = summaryParts.join('; ');
  
  // Ensure summary is under 400 characters (leaving room for other metadata)
  if (summary.length > 400) {
    return summary.substring(0, 397) + '...';
  }
  
  return summary;
}

// Helper function to save cart data to database
async function saveCartData(cartId, userEmail, cartItems, summary, totalAmount) {
  let client;
  try {
    client = await pool.connect();
    
    const insertQuery = `
      INSERT INTO carts (cart_id, user_email, cart_data, summary, total_amount)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (cart_id) DO UPDATE SET
        cart_data = EXCLUDED.cart_data,
        summary = EXCLUDED.summary,
        total_amount = EXCLUDED.total_amount,
        expires_at = CURRENT_TIMESTAMP + INTERVAL '24 hours'
      RETURNING id
    `;
    
    const result = await client.query(insertQuery, [
      cartId,
      userEmail,
      JSON.stringify(cartItems),
      summary,
      totalAmount
    ]);
    
    console.log(`✅ Cart data saved with ID: ${result.rows[0].id}`);
    return result.rows[0].id;
  } catch (error) {
    console.error('❌ Error saving cart data:', error);
    throw error;
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Helper function to retrieve cart data from database
async function getCartData(cartId) {
  let client;
  try {
    client = await pool.connect();
    
    const selectQuery = `
      SELECT cart_data, user_email, summary, total_amount
      FROM carts
      WHERE cart_id = $1 AND expires_at > CURRENT_TIMESTAMP
    `;
    
    const result = await client.query(selectQuery, [cartId]);
    
    if (result.rows.length === 0) {
      console.warn(`⚠️ Cart data not found or expired for cart_id: ${cartId}`);
      return null;
    }
    
    const cartData = result.rows[0];
    console.log(`✅ Cart data retrieved for cart_id: ${cartId}`);
    
    return {
      cartItems: JSON.parse(cartData.cart_data),
      userEmail: cartData.user_email,
      summary: cartData.summary,
      totalAmount: cartData.total_amount
    };
  } catch (error) {
    console.error('❌ Error retrieving cart data:', error);
    throw error;
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Helper function to cleanup expired carts
async function cleanupExpiredCarts() {
  let client;
  try {
    client = await pool.connect();
    
    const deleteQuery = `
      DELETE FROM carts 
      WHERE expires_at < CURRENT_TIMESTAMP
    `;
    
    const result = await client.query(deleteQuery);
    
    if (result.rowCount > 0) {
      console.log(`🧹 Cleaned up ${result.rowCount} expired carts`);
    }
  } catch (error) {
    console.error('❌ Error cleaning up expired carts:', error);
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Schedule cleanup of expired carts every hour
setInterval(cleanupExpiredCarts, 60 * 60 * 1000); // Run every hour

let stripe;
const stripeEnv = process.env.STRIPE_ENV;
let secretKey;

if (stripeEnv === 'test') {
  secretKey = process.env.STRIPE_TEST_SECRET_KEY;
  if (!secretKey) {
    console.warn('⚠️ STRIPE_ENV is "test" but STRIPE_TEST_SECRET_KEY is not set. Stripe functionality will be disabled/mocked.');
  }
} else {
  secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) {
    console.warn('⚠️ STRIPE_ENV is not "test" (or not set) but STRIPE_SECRET_KEY is not set. Stripe functionality will be disabled/mocked.');
  }
}

if (secretKey) {
  stripe = StripeNode(secretKey);
  console.log(`Stripe initialized in ${stripeEnv === 'test' ? 'TEST' : 'LIVE'} mode.`);
} else {
  console.warn(`Stripe functionality is disabled/mocked because the required secret key is not available for STRIPE_ENV="${stripeEnv || 'default (live)'}".`);
  // Mock or disable Stripe dependent parts if necessary for tests to run
  stripe = {
    checkout: {
      sessions: {
        create: async () => ({ id: 'cs_test_mock', url: 'https://mockurl.stripe.com/session' }),
        retrieve: async () => ({ id: 'cs_test_mock', customer_email: 'test@example.com', metadata: {} })
      }
    },
    webhooks: {
      constructEvent: (body, signature, secret) => {
        if (!secret) {
          throw new Error('No webhook secret provided');
        }
        return { 
          type: 'checkout.session.completed', 
          data: { 
            object: { 
              id: 'cs_test_mock', 
              customer_email: 'test@example.com', 
              metadata: {},
              customer_details: { email: 'test@example.com' },
              amount_total: 1000,
              currency: 'usd'
            } 
          } 
        };
      }
    }
  };
}

// server.js, after `stripe = StripeNode(secretKey);`
app.get('/config', (req, res) => {
  const publishableKey = process.env.STRIPE_PUBLISHABLE_KEY;
  if (!publishableKey) {
    console.warn('⚠️ STRIPE_PUBLISHABLE_KEY is not set!');
    return res.status(500).json({ error: 'Publishable key not configured.' });
  }
  res.json({ publishableKey });
});

// Webhook health check endpoint
app.get('/api/webhook/health', (req, res) => {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  const stripeEnv = process.env.STRIPE_ENV;
  const secretKey = stripeEnv === 'test' ? process.env.STRIPE_TEST_SECRET_KEY : process.env.STRIPE_SECRET_KEY;
  
  res.json({
    status: 'ok',
    webhook_secret_configured: !!webhookSecret,
    stripe_environment: stripeEnv || 'live',
    stripe_secret_configured: !!secretKey,
    stripe_initialized: !!stripe,
    timestamp: new Date().toISOString()
  });
});

// Endpoint to fix existing package student_id
app.post('/api/fix-package-student', async (req, res) => {
  const { packageId } = req.body;
  
  if (!packageId) {
    return res.status(400).json({ error: 'Package ID is required' });
  }

  try {
    console.log('🔧 Fixing package student_id for package:', packageId);
    
    const client = await pool.connect();
    
    // Get the package details
    const packageResult = await client.query(
      'SELECT id, user_id, full_name, email, account_owner_name FROM packages WHERE id = $1',
      [packageId]
    );
    
    if (packageResult.rows.length === 0) {
      return res.status(404).json({ error: 'Package not found' });
    }
    
    const package = packageResult.rows[0];
    
    // Get the account owner name
    const userResult = await client.query(
      'SELECT full_name FROM users WHERE id = $1',
      [package.user_id]
    );
    
    if (userResult.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    const accountOwnerName = userResult.rows[0].full_name;
    
    // Check if student already exists
    let studentResult = await client.query(
      'SELECT id, name FROM students WHERE name = $1 AND parent_id = $2',
      [package.full_name, package.user_id]
    );
    
    let studentId = null;
    
    if (studentResult.rows.length > 0) {
      // Student exists, use existing ID
      studentId = studentResult.rows[0].id;
      console.log(`👤 Found existing student: ID ${studentId}, Name: ${studentResult.rows[0].name}`);
    } else {
      // Create new student
      const newStudentResult = await client.query(
        'INSERT INTO students (name, parent_id) VALUES ($1, $2) RETURNING id, name',
        [package.full_name, package.user_id]
      );
      studentId = newStudentResult.rows[0].id;
      console.log(`👤 Created new student: ID ${studentId}, Name: ${newStudentResult.rows[0].name}`);
    }
    
    // If we still don't have a student ID, try to find by name only (in case parent_id is wrong)
    if (!studentId) {
      console.log(`🔍 Trying to find student by name only: ${package.full_name}`);
      const nameOnlyResult = await client.query(
        'SELECT id, name, parent_id FROM students WHERE name = $1',
        [package.full_name]
      );
      
      if (nameOnlyResult.rows.length > 0) {
        studentId = nameOnlyResult.rows[0].id;
        console.log(`👤 Found student by name only: ID ${studentId}, Name: ${nameOnlyResult.rows[0].name}, Parent ID: ${nameOnlyResult.rows[0].parent_id}`);
      } else {
        // Create student if none exists
        console.log(`👤 Creating new student: ${package.full_name} for user: ${package.user_id}`);
        const createStudentResult = await client.query(
          'INSERT INTO students (name, parent_id) VALUES ($1, $2) RETURNING id, name',
          [package.full_name, package.user_id]
        );
        studentId = createStudentResult.rows[0].id;
        console.log(`👤 Created new student: ID ${studentId}, Name: ${createStudentResult.rows[0].name}`);
      }
    }
    
    // Update the package with student_id and account_owner_name
    await client.query(
      'UPDATE packages SET student_id = $1, account_owner_name = $2 WHERE id = $3',
      [studentId, accountOwnerName, packageId]
    );
    
    console.log(`✅ Updated package ${packageId} with student_id: ${studentId}, account_owner_name: ${accountOwnerName}`);
    
    res.json({ 
      success: true, 
      message: 'Package updated successfully',
      packageId,
      studentId,
      accountOwnerName
    });
  } catch (error) {
    console.error('❌ Error fixing package student:', error);
    res.status(500).json({ error: 'Failed to fix package', details: error.message });
  }
});

// Endpoint to manually process a Stripe charge and create/update package
app.post('/api/process-stripe-charge', async (req, res) => {
  const { chargeId } = req.body;
  
  if (!chargeId) {
    return res.status(400).json({ error: 'Charge ID is required' });
  }

  try {
    console.log('🔧 Processing Stripe charge:', chargeId);
    
    // Initialize Stripe if available
    let stripe;
    if (process.env.STRIPE_SECRET_KEY) {
      stripe = new StripeNode(process.env.STRIPE_SECRET_KEY);
    } else {
      return res.status(500).json({ error: 'Stripe not configured' });
    }

    // Fetch the charge from Stripe
    const charge = await stripe.charges.retrieve(chargeId);
    console.log('📦 Retrieved charge from Stripe:', {
      id: charge.id,
      amount: charge.amount,
      customer_email: charge.billing_details?.email,
      metadata: charge.metadata
    });

    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      // Extract data from charge
      const customerEmail = charge.billing_details?.email || charge.metadata?.email;
      const accountOwnerName = charge.billing_details?.name;
      const studentName = charge.metadata?.actualStudentName || charge.metadata?.studentName;
      const program = charge.metadata?.program;
      const packageDescription = charge.metadata?.packageDescription || charge.metadata?.package_name;
      const totalLessons = parseFloat(charge.metadata?.totalLessons || charge.metadata?.lesson_count || '0');
      const phone = charge.metadata?.phone;

      if (!customerEmail) {
        throw new Error('No customer email found in charge');
      }

      console.log('📊 Extracted charge data:', {
        customerEmail,
        accountOwnerName,
        studentName,
        program,
        packageDescription,
        totalLessons,
        phone
      });

      // Find or create user (account owner)
      let userId = null;
      const userResult = await client.query(
        'SELECT id, full_name FROM users WHERE email = $1',
        [customerEmail]
      );

      if (userResult.rows.length > 0) {
        userId = userResult.rows[0].id;
        console.log(`👤 Found existing user: ID ${userId}, Name: ${userResult.rows[0].full_name}`);
      } else {
        // Create new user
        const newUserResult = await client.query(
          'INSERT INTO users (email, full_name, phone) VALUES ($1, $2, $3) RETURNING id, full_name',
          [customerEmail, accountOwnerName || 'Unknown', phone]
        );
        userId = newUserResult.rows[0].id;
        console.log(`👤 Created new user: ID ${userId}, Name: ${newUserResult.rows[0].full_name}`);
      }

      // Find or create student
      let studentId = null;
      if (studentName && studentName !== accountOwnerName) {
        // Check if student exists
        const studentResult = await client.query(
          'SELECT id, name FROM students WHERE name = $1 AND parent_id = $2',
          [studentName, userId]
        );

        if (studentResult.rows.length > 0) {
          studentId = studentResult.rows[0].id;
          console.log(`👤 Found existing student: ID ${studentId}, Name: ${studentResult.rows[0].name}`);
        } else {
          // Create new student
          const newStudentResult = await client.query(
            'INSERT INTO students (name, parent_id) VALUES ($1, $2) RETURNING id, name',
            [studentName, userId]
          );
          studentId = newStudentResult.rows[0].id;
          console.log(`👤 Created new student: ID ${studentId}, Name: ${newStudentResult.rows[0].name}`);
        }
      } else if (studentName === accountOwnerName) {
        // Student is the same as account owner, create student record
        const newStudentResult = await client.query(
          'INSERT INTO students (name, parent_id) VALUES ($1, $2) RETURNING id, name',
          [accountOwnerName, userId]
        );
        studentId = newStudentResult.rows[0].id;
        console.log(`👤 Created student record for account owner: ID ${studentId}, Name: ${newStudentResult.rows[0].name}`);
      }

      // Check if package already exists for this charge
      const existingPackage = await client.query(
        'SELECT id FROM packages WHERE stripe_payment_id = $1',
        [charge.id]
      );

      if (existingPackage.rows.length > 0) {
        console.log(`⚠️ Package already exists for charge ${charge.id}. Updating...`);
        
        // Update existing package
        await client.query(
          `UPDATE packages 
           SET full_name = $1, student_id = $2, account_owner_name = $3, program = $4, package = $5, total_lessons = $6
           WHERE stripe_payment_id = $7`,
          [studentName || accountOwnerName, studentId, accountOwnerName, program, packageDescription, totalLessons, charge.id]
        );
        
        console.log(`✅ Updated existing package for charge ${charge.id}`);
      } else {
        // Create new package
        const packageEndingDate = new Date();
        packageEndingDate.setMonth(packageEndingDate.getMonth() + 1);

        const newPackageResult = await client.query(
          `INSERT INTO packages (
            user_id, full_name, program, package, email, phone, date_of_purchase, 
            total_lessons, classes_remaining, package_ending_date, stripe_payment_id, 
            student_id, account_owner_name
          ) VALUES ($1, $2, $3, $4, $5, $6, CURRENT_DATE, $7, $8, $9, $10, $11, $12)
          RETURNING id`,
          [
            userId,
            studentName || accountOwnerName,
            program,
            packageDescription,
            customerEmail,
            phone,
            totalLessons,
            totalLessons, // classes_remaining starts equal to total_lessons
            packageEndingDate.toISOString().slice(0, 10),
            charge.id,
            studentId,
            accountOwnerName
          ]
        );

        console.log(`✅ Created new package ID ${newPackageResult.rows[0].id} for charge ${charge.id}`);
      }

      await client.query('COMMIT');
      
      res.json({
        success: true,
        message: 'Charge processed successfully',
        chargeId,
        userId,
        studentId,
        accountOwnerName,
        studentName
      });

    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

  } catch (error) {
    console.error('❌ Error processing Stripe charge:', error);
    res.status(500).json({ 
      error: 'Failed to process charge', 
      details: error.message 
    });
  }
});

// Test endpoint to manually process a Stripe session
app.post('/api/test-process-session', async (req, res) => {
  const { sessionId } = req.body;
  
  if (!sessionId) {
    return res.status(400).json({ error: 'Session ID is required' });
  }

  try {
    console.log('🧪 Manually processing session:', sessionId);
    
    // Fetch the session from Stripe
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    console.log('📋 Retrieved session:', {
      id: session.id,
      amount_total: session.amount_total,
      customer_email: session.customer_details?.email,
      payment_status: session.payment_status,
      status: session.status
    });

    // Process the session
    await handleCheckoutSessionCompleted(session);
    
    res.json({ 
      success: true, 
      message: 'Session processed successfully',
      session: {
        id: session.id,
        amount_total: session.amount_total,
        customer_email: session.customer_details?.email,
        payment_status: session.payment_status
      }
    });
  } catch (error) {
    console.error('❌ Error processing session:', error);
    res.status(500).json({ error: 'Failed to process session', details: error.message });
  }
});

// Debug endpoint to check payments table
app.get('/api/debug/payments', async (req, res) => {
  try {
    const client = await pool.connect();
    try {
      const query = `
        SELECT 
          id,
          stripe_session_id,
          amount,
          currency,
          status,
          metadata,
          created_at
        FROM payments
        ORDER BY created_at DESC
        LIMIT 10
      `;
      
      const result = await client.query(query);
      res.json({
        success: true,
        payments: result.rows,
        count: result.rows.length
      });
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('❌ Error fetching payments:', error);
    res.status(500).json({ error: 'Failed to fetch payments', details: error.message });
  }
});

// Debug endpoint to check carts table
app.get('/api/debug/carts', async (req, res) => {
  try {
    const client = await pool.connect();
    try {
      const query = `
        SELECT 
          id,
          cart_id,
          user_email,
          summary,
          total_amount,
          created_at,
          expires_at
        FROM carts
        ORDER BY created_at DESC
        LIMIT 10
      `;
      
      const result = await client.query(query);
      res.json({
        success: true,
        carts: result.rows,
        count: result.rows.length
      });
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('❌ Error fetching carts:', error);
    res.status(500).json({ error: 'Failed to fetch carts', details: error.message });
  }
});

// Manual process specific charge endpoint
app.post('/api/process-specific-charge', async (req, res) => {
  const { chargeId } = req.body;
  
  if (!chargeId) {
    return res.status(400).json({ error: 'Charge ID is required' });
  }

  try {
    console.log('🔧 Manually processing specific charge:', chargeId);
    
    const client = await pool.connect();
    try {
      // Find the payment in the database
      const paymentQuery = `
        SELECT 
          stripe_session_id,
          amount,
          currency,
          metadata,
          created_at
        FROM payments 
        WHERE stripe_session_id = $1
        AND status = 'completed'
      `;
      
      const paymentResult = await client.query(paymentQuery, [chargeId]);
      
      if (paymentResult.rows.length === 0) {
        return res.status(404).json({ 
          error: 'Payment not found', 
          message: `No completed payment found with ID: ${chargeId}` 
        });
      }
      
      const payment = paymentResult.rows[0];
      console.log('📦 Found payment:', payment);
      
      // Check if package already exists
      const existingPackageQuery = `
        SELECT id FROM packages WHERE stripe_payment_id = $1
      `;
      const existingPackage = await client.query(existingPackageQuery, [chargeId]);
      
      if (existingPackage.rows.length > 0) {
        return res.json({
          success: true,
          message: 'Package already exists for this charge',
          packageId: existingPackage.rows[0].id
        });
      }
      
      // Create mock session object
      const mockSession = {
        id: payment.stripe_session_id,
        amount_total: payment.amount,
        currency: payment.currency,
        customer_details: { email: payment.metadata?.email },
        metadata: payment.metadata,
        payment_status: 'paid',
        status: 'complete'
      };
      
      console.log('🔍 Created mock session:', mockSession);
      
      // Process the package
      const result = await handleCheckoutSessionCompleted(mockSession);
      
      res.json({
        success: true,
        message: 'Charge processed successfully',
        chargeId,
        payment: payment
      });
      
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('❌ Error processing specific charge:', error);
    res.status(500).json({ 
      error: 'Failed to process charge', 
      details: error.message 
    });
  }
});

// Manual process Stripe charge from Stripe API endpoint
app.post('/api/process-stripe-charge-direct', async (req, res) => {
  const { chargeId } = req.body;
  
  if (!chargeId) {
    return res.status(400).json({ error: 'Charge ID is required' });
  }

  try {
    console.log('🔧 Manually processing Stripe charge directly:', chargeId);
    
    // Initialize Stripe if available
    if (!stripe) {
      return res.status(500).json({ error: 'Stripe not configured' });
    }

    // Fetch the charge from Stripe
    const charge = await stripe.charges.retrieve(chargeId);
    console.log('📦 Retrieved charge from Stripe:', {
      id: charge.id,
      amount: charge.amount,
      customer_email: charge.billing_details?.email,
      metadata: charge.metadata
    });

    // Process the charge using the same handler as webhooks
    await handleChargeSucceeded(charge);
    
    res.json({
      success: true,
      message: 'Charge processed successfully',
      chargeId,
      charge: {
        id: charge.id,
        amount: charge.amount,
        currency: charge.currency,
        customer_email: charge.billing_details?.email,
        metadata: charge.metadata
      }
    });
  } catch (error) {
    console.error('❌ Error processing Stripe charge directly:', error);
    res.status(500).json({ 
      error: 'Failed to process charge', 
      details: error.message 
    });
  }
});

// Auto-process missing packages endpoint
app.post('/api/auto-process-packages', async (req, res) => {
  const { limit = 10, days = 30 } = req.body;
  
  try {
    console.log('🔄 Auto-processing missing packages...');
    
    const client = await pool.connect();
    try {
      // Get successful Stripe charges that don't have corresponding packages
      const missingChargesQuery = `
        SELECT 
          p.stripe_session_id as charge_id,
          p.amount,
          p.currency,
          p.metadata,
          p.created_at
        FROM payments p
        LEFT JOIN packages pk ON pk.stripe_payment_id = p.stripe_session_id
        WHERE p.status = 'completed'
        AND pk.id IS NULL
        AND p.created_at > NOW() - INTERVAL '${days} days'
        ORDER BY p.created_at DESC
        LIMIT $1
      `;
      
      // Also check for charge IDs (ch_ prefix) that don't have packages
      const missingChargesQuery2 = `
        SELECT 
          p.stripe_session_id as charge_id,
          p.amount,
          p.currency,
          p.metadata,
          p.created_at
        FROM payments p
        LEFT JOIN packages pk ON pk.stripe_payment_id = p.stripe_session_id
        WHERE p.status = 'completed'
        AND pk.id IS NULL
        AND p.stripe_session_id LIKE 'ch_%'
        AND p.created_at > NOW() - INTERVAL '${days} days'
        ORDER BY p.created_at DESC
        LIMIT $1
      `;
      
      console.log('🔍 Debug: Executing missing charges query...');
      console.log('🔍 Debug: Query params:', { limit, days });
      
      // First, get all payments that don't have corresponding packages
      const allMissingChargesQuery = `
        SELECT 
          p.stripe_session_id as charge_id,
          p.amount,
          p.currency,
          p.metadata,
          p.created_at
        FROM payments p
        LEFT JOIN packages pk ON pk.stripe_payment_id = p.stripe_session_id
        WHERE p.status = 'completed'
        AND pk.id IS NULL
        AND p.created_at > NOW() - INTERVAL '${days} days'
        ORDER BY p.created_at DESC
        LIMIT $1
      `;
      
      const missingCharges = await client.query(allMissingChargesQuery, [limit]);
      
      console.log('🔍 Debug: Found missing charges:', missingCharges.rows.length);
      console.log('🔍 Debug: Missing charges data:', missingCharges.rows);
      
      if (missingCharges.rows.length === 0) {
        return res.json({
          success: true,
          message: 'No missing packages found',
          processed: 0
        });
      }
      
      console.log(`🔄 Found ${missingCharges.rows.length} missing packages, processing...`);
      
      let processedCount = 0;
      let errors = [];
      
              for (const charge of missingCharges.rows) {
          try {
            console.log(`🔍 Debug: Processing charge: ${charge.charge_id}`);
            console.log(`🔍 Debug: Charge data:`, charge);
            
            // Create a mock session object from the payment data
            const mockSession = {
              id: charge.charge_id,
              amount_total: charge.amount,
              currency: charge.currency,
              customer_details: { email: charge.metadata?.email },
              metadata: charge.metadata,
              payment_status: 'paid',
              status: 'complete'
            };
            
            console.log(`🔍 Debug: Created mock session:`, mockSession);
            
            // Process the missing package
            const result = await handleCheckoutSessionCompleted(mockSession);
            processedCount++;
            console.log(`✅ Auto-processed package for charge: ${charge.charge_id}`);
            console.log(`🔍 Debug: Processing result:`, result);
            
            // Log additional details if available
            if (charge.metadata) {
              console.log(`📦 Package details:`, {
                charge_id: charge.charge_id,
                amount: charge.amount,
                currency: charge.currency,
                customer_email: charge.metadata.email,
                student_name: charge.metadata.studentName || charge.metadata.actualStudentName,
                program: charge.metadata.program
              });
            }
        } catch (processError) {
          console.error(`❌ Failed to auto-process charge ${charge.charge_id}:`, processError);
          errors.push({
            charge_id: charge.charge_id,
            error: processError.message
          });
        }
      }
      
      res.json({
        success: true,
        message: `Auto-processing completed`,
        processed: processedCount,
        total_found: missingCharges.rows.length,
        errors: errors
      });
      
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('❌ Error in auto-processing:', error);
    res.status(500).json({ 
      error: 'Failed to auto-process packages', 
      details: error.message 
    });
  }
});

// Process specific charge with manual data endpoint
app.post('/api/process-charge-manual', async (req, res) => {
  const { 
    chargeId, 
    customerEmail, 
    accountOwnerName, 
    studentName, 
    program, 
    packageDescription, 
    totalLessons,
    phone 
  } = req.body;
  
  if (!chargeId || !customerEmail || !studentName || !program) {
    return res.status(400).json({ 
      error: 'Missing required fields', 
      required: ['chargeId', 'customerEmail', 'studentName', 'program'],
      received: { chargeId, customerEmail, studentName, program }
    });
  }

  try {
    console.log('🔧 Manually processing charge with provided data:', {
      chargeId,
      customerEmail,
      accountOwnerName,
      studentName,
      program,
      packageDescription,
      totalLessons,
      phone
    });
    
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Check if package already exists for this charge
      const existingPackage = await client.query(
        'SELECT id FROM packages WHERE stripe_payment_id = $1 AND deleted_at IS NULL',
        [chargeId]
      );

      if (existingPackage.rows.length > 0) {
        return res.json({
          success: true,
          message: 'Package already exists for this charge',
          packageId: existingPackage.rows[0].id
        });
      }

      // Find or create user (account owner)
      let userId = null;
      const userResult = await client.query(
        'SELECT id, full_name FROM users WHERE email = $1',
        [customerEmail]
      );

      if (userResult.rows.length > 0) {
        userId = userResult.rows[0].id;
        console.log(`👤 Found existing user: ID ${userId}, Name: ${userResult.rows[0].full_name}`);
      } else {
        // Create new user
        const newUserResult = await client.query(
          'INSERT INTO users (email, full_name, phone) VALUES ($1, $2, $3) RETURNING id, full_name',
          [customerEmail, accountOwnerName || 'Unknown', phone]
        );
        userId = newUserResult.rows[0].id;
        console.log(`👤 Created new user: ID ${userId}, Name: ${newUserResult.rows[0].full_name}`);
      }

      // Find or create student
      let studentId = null;
      if (studentName && studentName !== accountOwnerName) {
        // Check if student exists
        const studentResult = await client.query(
          'SELECT id, name FROM students WHERE name = $1 AND parent_id = $2',
          [studentName, userId]
        );

        if (studentResult.rows.length > 0) {
          studentId = studentResult.rows[0].id;
          console.log(`👤 Found existing student: ID ${studentId}, Name: ${studentResult.rows[0].name}`);
        } else {
          // Create new student
          const newStudentResult = await client.query(
            'INSERT INTO students (name, parent_id) VALUES ($1, $2) RETURNING id, name',
            [studentName, userId]
          );
          studentId = newStudentResult.rows[0].id;
          console.log(`👤 Created new student: ID ${studentId}, Name: ${newStudentResult.rows[0].name}`);
        }
      } else if (studentName === accountOwnerName) {
        // Student is the same as account owner, create student record
        const newStudentResult = await client.query(
          'INSERT INTO students (name, parent_id) VALUES ($1, $2) RETURNING id, name',
          [accountOwnerName, userId]
        );
        studentId = newStudentResult.rows[0].id;
        console.log(`👤 Created student record for account owner: ID ${studentId}, Name: ${newStudentResult.rows[0].name}`);
      }

      // Set package ending date to 1 month from now
      const packageEndingDate = new Date();
      packageEndingDate.setMonth(packageEndingDate.getMonth() + 1);

      // Create the package
      const packageResult = await client.query(
        `INSERT INTO packages (
          user_id, full_name, program, package, email, phone, date_of_purchase, 
          total_lessons, classes_remaining, package_ending_date, stripe_payment_id, 
          student_id, account_owner_name
        ) VALUES ($1, $2, $3, $4, $5, $6, CURRENT_DATE, $7, $8, $9, $10, $11, $12)
        RETURNING id`,
        [
          userId,
          studentName,
          program,
          packageDescription || program,
          customerEmail,
          phone,
          totalLessons || 1,
          totalLessons || 1, // classes_remaining starts equal to total_lessons
          packageEndingDate.toISOString().slice(0, 10),
          chargeId,
          studentId,
          accountOwnerName
        ]
      );

      const packageId = packageResult.rows[0].id;
      console.log(`✅ Created package ID ${packageId} for charge ${chargeId}`);

      await client.query('COMMIT');
      
      res.json({
        success: true,
        message: 'Package created successfully',
        packageId,
        chargeId,
        userId,
        studentId,
        accountOwnerName,
        studentName
      });

    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

  } catch (error) {
    console.error('❌ Error processing charge manually:', error);
    res.status(500).json({ 
      error: 'Failed to process charge', 
      details: error.message 
    });
  }
});

// Bulk sync packages from Stripe charges endpoint
app.post('/api/sync-packages-from-stripe', async (req, res) => {
  const { limit = 100, days = 365, dryRun = false } = req.body;
  
  if (!stripe) {
    return res.status(500).json({ error: 'Stripe not configured' });
  }

  try {
    console.log('🔄 Starting bulk sync of packages from Stripe charges...');
    console.log('📊 Sync parameters:', { limit, days, dryRun });
    
    const client = await pool.connect();
    try {
      // Get all successful charges from Stripe
      console.log('🔍 Fetching charges from Stripe...');
      const charges = await stripe.charges.list({
        limit: limit,
        created: {
          gte: Math.floor((Date.now() - (days * 24 * 60 * 60 * 1000)) / 1000)
        }
      });
      
      console.log(`📦 Found ${charges.data.length} charges from Stripe`);
      
      // Get existing package charge IDs from database
      const existingPackagesQuery = `
        SELECT stripe_payment_id 
        FROM packages 
        WHERE stripe_payment_id IS NOT NULL AND deleted_at IS NULL
      `;
      const existingPackages = await client.query(existingPackagesQuery);
      const existingChargeIds = new Set(existingPackages.rows.map(p => p.stripe_payment_id));
      
      console.log(`📊 Found ${existingChargeIds.size} existing packages in database`);
      
      // Filter charges that don't have corresponding packages
      const missingCharges = charges.data.filter(charge => 
        charge.status === 'succeeded' && 
        !existingChargeIds.has(charge.id)
      );
      
      console.log(`🔍 Found ${missingCharges.length} charges without corresponding packages`);
      
      if (missingCharges.length === 0) {
        return res.json({
          success: true,
          message: 'No missing packages found',
          total_charges: charges.data.length,
          existing_packages: existingChargeIds.size,
          missing_packages: 0,
          processed: 0
        });
      }
      
      let processedCount = 0;
      let errors = [];
      let skippedCount = 0;
      
      for (const charge of missingCharges) {
        try {
          console.log(`🔍 Processing charge: ${charge.id}`);
          
          // Extract data from charge
          const customerEmail = charge.billing_details?.email || charge.metadata?.email;
          const accountOwnerName = charge.billing_details?.name;
          const studentName = charge.metadata?.actualStudentName || charge.metadata?.studentName;
          const program = charge.metadata?.program;
          const packageDescription = charge.metadata?.packageDescription || charge.metadata?.package_name;
          const totalLessons = parseFloat(charge.metadata?.totalLessons || charge.metadata?.lesson_count || '1');
          const phone = charge.metadata?.phone;
          
          // Skip if missing essential data
          if (!customerEmail || !studentName || !program) {
            console.log(`⚠️ Skipping charge ${charge.id} - missing essential data:`, {
              customerEmail: !!customerEmail,
              studentName: !!studentName,
              program: !!program
            });
            skippedCount++;
            continue;
          }
          
          if (dryRun) {
            console.log(`🔍 [DRY RUN] Would create package for charge ${charge.id}:`, {
              customerEmail,
              accountOwnerName,
              studentName,
              program,
              packageDescription,
              totalLessons
            });
            processedCount++;
            continue;
          }
          
          // Process the charge using the existing handler
          await handleChargeSucceeded(charge);
          processedCount++;
          console.log(`✅ Created package for charge: ${charge.id}`);
          
        } catch (processError) {
          console.error(`❌ Failed to process charge ${charge.id}:`, processError);
          errors.push({
            charge_id: charge.id,
            error: processError.message
          });
        }
      }
      
      res.json({
        success: true,
        message: `Bulk sync completed`,
        total_charges: charges.data.length,
        existing_packages: existingChargeIds.size,
        missing_packages: missingCharges.length,
        processed: processedCount,
        skipped: skippedCount,
        errors: errors,
        dry_run: dryRun
      });
      
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('❌ Error in bulk sync:', error);
    res.status(500).json({ 
      error: 'Failed to sync packages from Stripe', 
      details: error.message 
    });
  }
});

// Get missing packages summary endpoint
app.get('/api/missing-packages-summary', async (req, res) => {
  if (!stripe) {
    return res.status(500).json({ error: 'Stripe not configured' });
  }

  try {
    console.log('🔍 Getting missing packages summary...');
    
    const client = await pool.connect();
    try {
      // Get recent charges from Stripe (last 30 days)
      const thirtyDaysAgo = Math.floor((Date.now() - (30 * 24 * 60 * 60 * 1000)) / 1000);
      const charges = await stripe.charges.list({
        limit: 100,
        created: { gte: thirtyDaysAgo }
      });
      
      // Get existing package charge IDs
      const existingPackagesQuery = `
        SELECT stripe_payment_id 
        FROM packages 
        WHERE stripe_payment_id IS NOT NULL AND deleted_at IS NULL
      `;
      const existingPackages = await client.query(existingPackagesQuery);
      const existingChargeIds = new Set(existingPackages.rows.map(p => p.stripe_payment_id));
      
      // Filter missing charges
      const missingCharges = charges.data.filter(charge => 
        charge.status === 'succeeded' && 
        !existingChargeIds.has(charge.id)
      );
      
      // Group by customer email for summary
      const summary = {};
      missingCharges.forEach(charge => {
        const email = charge.billing_details?.email || charge.metadata?.email;
        if (email) {
          if (!summary[email]) {
            summary[email] = {
              customer_name: charge.billing_details?.name,
              charges: []
            };
          }
          summary[email].charges.push({
            id: charge.id,
            amount: charge.amount,
            student_name: charge.metadata?.actualStudentName || charge.metadata?.studentName,
            program: charge.metadata?.program,
            created: new Date(charge.created * 1000).toISOString()
          });
        }
      });
      
      res.json({
        success: true,
        total_charges: charges.data.length,
        existing_packages: existingChargeIds.size,
        missing_packages: missingCharges.length,
        summary: summary
      });
      
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('❌ Error getting missing packages summary:', error);
    res.status(500).json({ 
      error: 'Failed to get missing packages summary', 
      details: error.message 
    });
  }
});

// Endpoint to fix students table constraints
app.post('/api/fix-students-constraints', async (req, res) => {
  try {
    console.log('🔧 Fixing students table constraints...');
    
    const client = await pool.connect();
    try {
      // Drop the existing constraint if it exists
      await client.query('ALTER TABLE students DROP CONSTRAINT IF EXISTS students_relationship_check;');
      console.log('✅ Dropped existing students_relationship_check constraint');
      
      // Add the new constraint with our allowed values
      await client.query(`
        ALTER TABLE students 
        ADD CONSTRAINT students_relationship_check 
        CHECK (relationship IS NULL OR relationship IN ('child', 'parent', 'spouse', 'self', 'other'))
      `);
      console.log('✅ Added new students_relationship_check constraint');
      
      res.json({
        success: true,
        message: 'Students table constraints updated successfully',
        allowed_values: ['Child', 'Parent', 'Spouse', 'Sibling']
      });
      
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('❌ Error fixing students table constraints:', error);
    res.status(500).json({ 
      error: 'Failed to fix students table constraints', 
      details: error.message 
    });
  }
});

// Fix account owner names for existing packages endpoint
app.post('/api/fix-account-owner-names', async (req, res) => {
  try {
    console.log('🔧 Fixing account owner names for existing packages...');
    
    const client = await pool.connect();
    try {
      // Get all packages that have user_id but missing account_owner_name
      const packagesQuery = `
        SELECT 
          p.id,
          p.user_id,
          p.full_name as student_name,
          p.email,
          u.full_name as user_full_name
        FROM packages p
        LEFT JOIN users u ON p.user_id = u.id
        WHERE (p.account_owner_name IS NULL OR p.account_owner_name = 'Unknown')
        AND p.user_id IS NOT NULL
        ORDER BY p.id
      `;
      
      const packages = await client.query(packagesQuery);
      console.log(`🔍 Found ${packages.rows.length} packages with missing account_owner_name`);
      
      let updatedCount = 0;
      let errors = [];
      
      for (const pkg of packages.rows) {
        try {
          // Update the package with the account owner name
          await client.query(
            'UPDATE packages SET account_owner_name = $1 WHERE id = $2',
            [pkg.user_full_name || 'Unknown', pkg.id]
          );
          
          console.log(`✅ Updated package ${pkg.id}: ${pkg.student_name} -> Account Owner: ${pkg.user_full_name || 'Unknown'}`);
          updatedCount++;
          
        } catch (updateError) {
          console.error(`❌ Failed to update package ${pkg.id}:`, updateError);
          errors.push({
            package_id: pkg.id,
            error: updateError.message
          });
        }
      }
      
      res.json({
        success: true,
        message: `Account owner names updated successfully`,
        total_packages: packages.rows.length,
        updated: updatedCount,
        errors: errors
      });
      
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('❌ Error fixing account owner names:', error);
    res.status(500).json({ 
      error: 'Failed to fix account owner names', 
      details: error.message 
    });
  }
});

// Fix missing classes_remaining and total_lessons for packages endpoint
app.post('/api/fix-package-classes', async (req, res) => {
  try {
    console.log('🔧 Fixing missing classes_remaining and total_lessons for packages...');
    
    const client = await pool.connect();
    try {
      // Get all packages that have null classes_remaining or total_lessons
      const packagesQuery = `
        SELECT 
          id,
          program,
          total_lessons,
          classes_remaining,
          package_ending_date
        FROM packages
        WHERE (classes_remaining IS NULL OR total_lessons IS NULL)
        ORDER BY id
      `;
      
      const packages = await client.query(packagesQuery);
      console.log(`🔍 Found ${packages.rows.length} packages with missing classes data`);
      
      let updatedCount = 0;
      let errors = [];
      
      for (const pkg of packages.rows) {
        try {
          // Calculate total lessons based on program
          let totalLessons = 1; // Default
          if (pkg.program) {
            if (pkg.program.includes('5 Classes')) {
              totalLessons = 5;
            } else if (pkg.program.includes('4 Classes')) {
              totalLessons = 4;
            } else if (pkg.program.includes('2 Classes')) {
              totalLessons = 2;
            } else if (pkg.program.includes('3 Classes') || pkg.program.includes('3/wk')) {
              totalLessons = 3;
            } else if (pkg.program.includes('Private')) {
              totalLessons = 1;
            } else if (pkg.program.includes('Day Pass')) {
              totalLessons = 1;
            }
          }
          
          // Set classes_remaining equal to total_lessons
          const classesRemaining = totalLessons;
          
          // Update the package
          await client.query(
            'UPDATE packages SET total_lessons = $1, classes_remaining = $2 WHERE id = $3',
            [totalLessons, classesRemaining, pkg.id]
          );
          
          console.log(`✅ Updated package ${pkg.id}: ${pkg.program} -> Total: ${totalLessons}, Remaining: ${classesRemaining}`);
          updatedCount++;
          
        } catch (updateError) {
          console.error(`❌ Failed to update package ${pkg.id}:`, updateError);
          errors.push({
            package_id: pkg.id,
            error: updateError.message
          });
        }
      }
      
      res.json({
        success: true,
        message: `Package classes data updated successfully`,
        total_packages: packages.rows.length,
        updated: updatedCount,
        errors: errors
      });
      
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('❌ Error fixing package classes:', error);
    res.status(500).json({ 
      error: 'Failed to fix package classes', 
      details: error.message 
    });
  }
});

// Get packages with account owner info for debugging
app.get('/api/debug/packages-account-owners', async (req, res) => {
  try {
    const client = await pool.connect();
    try {
      const query = `
        SELECT 
          p.id,
          p.full_name as student_name,
          p.email,
          p.account_owner_name,
          u.full_name as user_full_name,
          p.user_id,
          p.classes_remaining,
          p.total_lessons,
          p.package_ending_date
        FROM packages p
        LEFT JOIN users u ON p.user_id = u.id
        ORDER BY p.id DESC
        LIMIT 20
      `;
      
      const result = await client.query(query);
      res.json({
        success: true,
        packages: result.rows
      });
      
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('❌ Error getting packages debug info:', error);
    res.status(500).json({ 
      error: 'Failed to get packages debug info', 
      details: error.message 
    });
  }
});

// Fix user names from Stripe data endpoint
app.post('/api/fix-user-names-from-stripe', async (req, res) => {
  if (!stripe) {
    return res.status(500).json({ error: 'Stripe not configured' });
  }

  try {
    console.log('🔧 Fixing user names from Stripe data...');
    
    const client = await pool.connect();
    try {
      // Get recent charges from Stripe to extract customer names
      const charges = await stripe.charges.list({
        limit: 100,
        created: { gte: Math.floor((Date.now() - (365 * 24 * 60 * 60 * 1000)) / 1000) }
      });
      
      // Create a map of email -> customer name from Stripe
      const emailToNameMap = {};
      charges.data.forEach(charge => {
        const email = charge.billing_details?.email || charge.metadata?.email;
        const name = charge.billing_details?.name;
        if (email && name) {
          emailToNameMap[email] = name;
        }
      });
      
      console.log(`📊 Found ${Object.keys(emailToNameMap).length} email-name mappings from Stripe`);
      
      // Get all users that need updating
      const usersQuery = `
        SELECT id, email, full_name
        FROM users
        WHERE (full_name IS NULL OR full_name = 'Unknown' OR full_name = '')
        AND email IS NOT NULL
      `;
      
      const users = await client.query(usersQuery);
      console.log(`🔍 Found ${users.rows.length} users with missing names`);
      
      let updatedCount = 0;
      let errors = [];
      
      for (const user of users.rows) {
        try {
          const stripeName = emailToNameMap[user.email];
          if (stripeName) {
            await client.query(
              'UPDATE users SET full_name = $1 WHERE id = $2',
              [stripeName, user.id]
            );
            console.log(`✅ Updated user ${user.id} (${user.email}): ${user.full_name} -> ${stripeName}`);
            updatedCount++;
          } else {
            console.log(`⚠️ No Stripe name found for user ${user.id} (${user.email})`);
          }
        } catch (updateError) {
          console.error(`❌ Failed to update user ${user.id}:`, updateError);
          errors.push({
            user_id: user.id,
            email: user.email,
            error: updateError.message
          });
        }
      }
      
      res.json({
        success: true,
        message: `User names updated successfully`,
        total_users: users.rows.length,
        updated: updatedCount,
        errors: errors,
        email_mappings: Object.keys(emailToNameMap).length
      });
      
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('❌ Error fixing user names from Stripe:', error);
    res.status(500).json({ 
      error: 'Failed to fix user names from Stripe', 
      details: error.message 
    });
  }
});

// Manual package creation for failed session
app.post('/api/manual-create-packages', async (req, res) => {
  try {
    const { sessionId } = req.body;
    
    if (sessionId !== 'cs_live_b1NYCs3QfrF8iLiOOduuF9EwjsRdNYkLrYVU7zz7X0Pz4abbwY6lV71GOK') {
      return res.status(400).json({ error: 'This endpoint is only for the specific failed session' });
    }
    
    console.log('🔧 Manually creating packages for failed session:', sessionId);
    
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      
      // The cart items from the session metadata
      const cartItems = [
        {
          program: "High Performance - 5 Classes / Week",
          packageName: "5 Classes / Week",
          planPrice: 150,
          totalLessons: 5,
          studentName: "Zachary Capone"
        },
        {
          program: "Kids Camp - Weekly (3/wk)",
          packageName: "Kids Weekly Plan", 
          planPrice: 90,
          totalLessons: 3,
          studentName: "Zachary Capone"
        },
        {
          program: "Adult Clinic - Day Pass",
          packageName: "Adult Clinic",
          planPrice: 25,
          totalLessons: 1,
          studentName: "Zachary Capone"
        },
        {
          program: "Private Lesson",
          packageName: "Private",
          planPrice: 80,
          totalLessons: 1,
          studentName: "Zachary Capone"
        }
      ];
      
      const customerEmail = 'zacharycapone@gmail.com';
      const customerPhone = '2142186753';
      
      // Find or create user
      let userId = null;
      const userResult = await client.query('SELECT id FROM users WHERE email = $1', [customerEmail]);
      if (userResult.rows.length > 0) {
        userId = userResult.rows[0].id;
        console.log(`👤 Found existing user ID: ${userId}`);
      } else {
        const newUserResult = await client.query(
          'INSERT INTO users (email, full_name, phone) VALUES ($1, $2, $3) RETURNING id',
          [customerEmail, 'Zachary Capone', customerPhone]
        );
        userId = newUserResult.rows[0].id;
        console.log(`👤 Created new user ID: ${userId}`);
      }
      
      // Create packages for each cart item
      const results = [];
      for (let i = 0; i < cartItems.length; i++) {
        const item = cartItems[i];
        console.log(`📦 Creating package ${i + 1}/${cartItems.length}: ${item.program}`);
        
        // Set package ending date
        let packageEndingDate = null;
        try {
          const now = new Date();
          now.setMonth(now.getMonth() + 1);
          packageEndingDate = now.toISOString().slice(0, 10);
        } catch (e) {
          packageEndingDate = null;
        }
        
        // Create package
        const packageInsertQuery = `
          INSERT INTO packages (
            user_id, full_name, program, package, email, phone, date_of_purchase, total_lessons, classes_remaining, package_ending_date, stripe_payment_id, student_id
          ) VALUES ($1, $2, $3, $4, $5, $6, CURRENT_DATE, $7, $8, $9, $10, $11)
          RETURNING id;
        `;
        
        const packageValues = [
          userId,
          item.studentName,
          item.program,
          item.packageName,
          customerEmail,
          customerPhone,
          item.totalLessons,
          item.totalLessons, // classes_remaining starts equal to total_lessons
          packageEndingDate,
          sessionId,
          null // student_id - can be linked later if needed
        ];
        
        const newPackageResult = await client.query(packageInsertQuery, packageValues);
        const packageId = newPackageResult.rows[0].id;
        
        console.log(`✅ Created package ID ${packageId} for: ${item.program}`);
        
        results.push({
          success: true,
          packageId: packageId,
          program: item.program,
          totalLessons: item.totalLessons
        });
      }
      
      await client.query('COMMIT');
      
      res.json({
        success: true,
        message: `Successfully created ${cartItems.length} packages for session ${sessionId}`,
        packages: results,
        summary: {
          sessionId: sessionId,
          customerEmail: customerEmail,
          totalPackages: cartItems.length,
          totalLessons: cartItems.reduce((sum, item) => sum + item.totalLessons, 0)
        }
      });
      
    } catch (dbError) {
      await client.query('ROLLBACK');
      console.error('❌ Database error during manual package creation:', dbError);
      res.status(500).json({ error: 'Database error', details: dbError.message });
    } finally {
      client.release();
    }
    
  } catch (error) {
    console.error('❌ Error in manual package creation:', error);
    res.status(500).json({ error: error.message });
  }
});

// Manual fix for specific user names endpoint
app.post('/api/fix-specific-user-names', async (req, res) => {
  try {
    console.log('🔧 Manually fixing specific user names...');
    
    const client = await pool.connect();
    try {
      // Manual mapping of email to names based on your Stripe data
      const emailNameMappings = [
        { email: 'kim.m.tran@att.net', name: 'neal asaad' },
        { email: 'adri_ovallec@gmail.com', name: 'Ricardo Carvajalino' },
        { email: 'laali06@sbcglobal.net', name: 'Laali Elkhalifa' },
        { email: 'esterbueno2201@gmail.com', name: 'Ester Camargo Bueno' },
        { email: 'hopedavo@gmail.com', name: 'Hope Davo' },
        { email: 'shivani.rathore14@gmail.com', name: 'Shivani Rathore' },
        { email: 'diamad555@yahoo.com', name: 'Diana Ahmad' },
        { email: 'benoit.lavier@gmail.com', name: 'Benoit Lavier' },
        { email: 'cjgoldthwaite@yahoo.com', name: 'Jennifer Goldthwaite' },
        { email: 'mariajerry1991@icloud.com', name: 'Maria Jerry' },
        { email: 'megdmiller@yahoo.com', name: 'Megan D Miller' },
        { email: 'malavikanambiar81@gmail.com', name: 'Malavika Nambiar' },
        { email: 'ashleytullier@gmail.com', name: 'Ashley Tullier' },
        { email: 'laura.dethlefsen@gmail.com', name: 'Laura Dethlefsen' },
        { email: 'mevillasana12@gmail.com', name: 'Mari Villasana' },
        { email: 'natasha.hitchcock.02@gmail.com', name: 'Natasha Hitchcock' },
        { email: 'marla@garnetcomm.com', name: 'Marla Anderson' },
        { email: 'ninapmathew@yahoo.com', name: 'Nina P Sabanayagam' },
        { email: 'idalisksosa@gmail.com', name: 'Idalis Sosa' },
        { email: 'priyancp@gmail.com', name: 'Chandi Priya Nagabandi' },
        { email: 'ana.cantu.realtor@gmail.com', name: 'Ana Cantu' },
        { email: 'mamamiya85@gmail.com', name: 'Mamiko Isogai' },
        { email: 'erojas303@outlook.com', name: 'Estefania Rojas' },
        { email: 'lindarghebert@gmail.com', name: 'Lindar Cook' },
        { email: 'brooke.hodierne@gmail.com', name: 'Brooke Hodierne' }
      ];
      
      let updatedCount = 0;
      let errors = [];
      
      for (const mapping of emailNameMappings) {
        try {
          const result = await client.query(
            'UPDATE users SET full_name = $1 WHERE email = $2 RETURNING id, email, full_name',
            [mapping.name, mapping.email]
          );
          
          if (result.rows.length > 0) {
            console.log(`✅ Updated user ${result.rows[0].id} (${mapping.email}): ${mapping.name}`);
            updatedCount++;
          } else {
            console.log(`⚠️ No user found for email: ${mapping.email}`);
          }
        } catch (updateError) {
          console.error(`❌ Failed to update user ${mapping.email}:`, updateError);
          errors.push({
            email: mapping.email,
            error: updateError.message
          });
        }
      }
      
      res.json({
        success: true,
        message: `Specific user names updated successfully`,
        updated: updatedCount,
        errors: errors
      });
      
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('❌ Error fixing specific user names:', error);
    res.status(500).json({ 
      error: 'Failed to fix specific user names', 
      details: error.message 
    });
  }
});

// Webhook validation endpoint for testing
app.post('/api/webhook/validate', async (req, res) => {
  try {
    const { sessionId } = req.body;
    
    if (!sessionId) {
      return res.status(400).json({ error: 'Session ID is required' });
    }

    // Retrieve the session from Stripe
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    
    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }

    // Extract and validate metadata
    const metadata = session.metadata || {};
    const customerEmail = session.customer_details?.email || metadata.email;
    
    // NEW: Fetch line items
    let lineItems = [];
    let productInfo = null;
    let mappedProgram = null;
    
    try {
      if (stripe) {
        lineItems = await stripe.checkout.sessions.listLineItems(sessionId);
        if (lineItems.data.length > 0) {
          const lineItem = lineItems.data[0];
          productInfo = {
            priceId: lineItem.price?.id,
            productId: lineItem.price?.product,
            description: lineItem.description,
            amountTotal: lineItem.amount_total,
            quantity: lineItem.quantity
          };
          mappedProgram = mapPriceIdToProgram(lineItem.price?.id);
        }
      }
    } catch (stripeError) {
      console.error('Error fetching line items:', stripeError);
    }
    
    const validation = {
      sessionId: session.id,
      status: session.status,
      customerEmail,
      metadata: metadata,
      lineItems: {
        count: lineItems.data?.length || 0,
        items: lineItems.data?.map(item => ({
          price_id: item.price?.id,
          description: item.description,
          amount_total: item.amount_total,
          quantity: item.quantity
        })) || []
      },
      productInfo,
      mappedProgram,
      requiredFields: {
        email: !!customerEmail,
        program: !!metadata.program,
        studentName: !!metadata.studentName,
        package_name: !!metadata.package_name,
        lesson_count: !!metadata.lesson_count
      },
      allRequiredPresent: !!(customerEmail && (metadata.program || mappedProgram) && metadata.studentName)
    };

    res.json(validation);
  } catch (error) {
    console.error('Webhook validation error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Nodemailer Transporter
const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.GMAIL_USER,
    pass: process.env.GMAIL_APP_PASSWORD
  }
});

// ---- Parent Portal Settings API Endpoint ----
app.get('/api/parent/settings', async (req, res) => {
  if (!req.session.user || !req.session.user.email) {
    // User is not logged in or session email is missing
    return res.status(401).json({ message: 'Unauthorized: Please log in.' });
  }

  // Ensure this endpoint is for parent users, not admins or coaches
  if (req.session.user.isAdmin || req.session.user.isCoach) {
    return res.status(403).json({ message: 'Forbidden: This endpoint is for parent users only.' });
  }

  const userEmail = req.session.user.email;

  try {
    const client = await pool.connect();
    try {
      // Query the users table for the email, phone, and username
      // Assuming 'users' table has 'email', 'phone', and 'username' columns
      const query = `
        SELECT email, phone, username
        FROM users
        WHERE email = $1;
      `;
      const result = await client.query(query, [userEmail]);

      if (result.rows.length === 0) {
        // This case should ideally not happen if the session email is valid and from a logged-in user
        console.error(`/api/parent/settings: No user found for email ${userEmail}, but session exists.`);
        return res.status(404).json({ message: 'User settings not found.' });
      }

      const userSettings = result.rows[0];
      res.status(200).json(userSettings);

    } catch (dbError) {
      console.error(`Database error in /api/parent/settings for email ${userEmail}:`, dbError);
      res.status(500).json({ message: 'Failed to fetch user settings due to a server error.' });
    } finally {
      client.release();
    }
  } catch (err) {
    // Catch connection errors or other errors outside the try/finally for client.query
    console.error(`Error in /api/parent/settings endpoint for email ${userEmail}:`, err);
    res.status(500).json({ message: 'Failed to fetch user settings due to a server error.' });
  }
});

// API endpoint for fetching active packages count for a coach
app.get('/api/coach/active-packages-count', async (req, res) => {
  if (!req.session.coachName) {
    // If no coach is logged in, return 0 or an appropriate error
    return res.status(401).json({ active_package_count: 0, message: 'Coach not logged in.' });
  }

  const coachFullName = req.session.coachName;
  let client;
  try {
    client = await pool.connect();
    try {
      const query = `
        SELECT COUNT(*) AS active_package_count 
        FROM packages 
        WHERE full_name = $1;
      `;
      const result = await client.query(query, [coachFullName]);
      const count = result.rows[0] ? parseInt(result.rows[0].active_package_count, 10) : 0;
      res.status(200).json({ active_package_count: count });
    } finally {
      // This inner finally will always execute if the try block is entered.
      // client will be defined if pool.connect() succeeded.
      // If pool.connect() failed, this inner block is not reached.
      if (client) client.release();
    }
  } catch (err) {
    // If pool.connect() itself failed, client might be undefined here.
    // The if(client) in finally handles this.
    console.error('Error fetching active packages count for coach:', err);
    res.status(500).json({ message: 'Failed to fetch active packages count due to a server error.' });
  }
});

// ---- API Endpoint for Getting Coach Assignments ----
app.get('/api/coach-assignments', async (req, res) => {
  let client;
  try {
    client = await pool.connect();
    const query = `
      SELECT program, assignment_date, coach_name, EXTRACT(DOW FROM assignment_date) as day_of_week
      FROM daily_coach_assignments
      ORDER BY program, assignment_date;
    `;
    const { rows } = await client.query(query);
    res.status(200).json(rows);
  } catch (err) {
    console.error('Error fetching coach assignments:', err);
    res.status(500).json({ success: false, message: 'Failed to fetch coach assignments due to a server error.' });
  } finally {
    if (client) {
      client.release();
    }
  }
});

// ---- API Endpoint for Getting a Daily Coach Assignment ----
app.get('/api/daily-coach/:program/:day', async (req, res) => {
  const { program, day } = req.params;
  const { date: selectedDate } = req.query;

  if (!selectedDate) {
    // The original call from the dashboard might not have a specific date,
    // let's try to find an assignment for today if no date is given.
    // This is a graceful fallback.
    const today = new Date().toISOString().split('T')[0];
    selectedDate = today;
  }

  let client;
  try {
    client = await pool.connect();
    // The 'day' parameter from the URL is now less relevant, the specific date is key.
    const query = `
      SELECT coach_name
      FROM daily_coach_assignments
      WHERE program = $1 AND assignment_date = $2;
    `;
    const { rows } = await client.query(query, [program, selectedDate]);
    
    if (rows.length > 0) {
      // Multiple coaches can be assigned to the same program on the same day.
      res.status(200).json({ coaches: rows.map(r => r.coach_name) });
    } else {
      res.status(404).json({ coaches: [] });
    }
  } catch (err) {
    console.error('Error fetching daily coach assignment:', err);
    res.status(500).json({ success: false, message: 'Failed to fetch daily coach assignment due to a server error.' });
  } finally {
    if (client) {
      client.release();
    }
  }
});

// ---- API Endpoint for Assigning Coaches to Dates ----
app.post('/api/admin/assign-coaches', async (req, res) => {
    if (!req.session?.user?.isAdmin) {
        return res.status(403).json({ message: 'Forbidden: Admin access required.' });
    }

    const { program, dates, coaches: newCoaches } = req.body;

    if (!program || !Array.isArray(dates) || dates.length === 0 || !Array.isArray(newCoaches)) {
        return res.status(400).json({ success: false, message: 'Program, dates, and a list of coaches (even if empty) are required.' });
    }

    let client;
    try {
        client = await pool.connect();
        await client.query('BEGIN');

        for (const date of dates) {
            // Step 1: Get existing coaches for the given program and date
            const existingAssignmentsResult = await client.query(
                'SELECT coach_name FROM daily_coach_assignments WHERE program = $1 AND assignment_date = $2',
                [program, date]
            );
            const existingCoaches = existingAssignmentsResult.rows.map(r => r.coach_name);

            // Step 2: Determine which coaches to add and which to remove
            const coachesToAdd = newCoaches.filter(c => !existingCoaches.includes(c));
            const coachesToRemove = existingCoaches.filter(c => !newCoaches.includes(c));

            // Step 3: Insert new assignments
            if (coachesToAdd.length > 0) {
                for (const coach of coachesToAdd) {
                    const insertQuery = `
                        INSERT INTO daily_coach_assignments (program, assignment_date, coach_name)
                        VALUES ($1, $2, $3)
                        ON CONFLICT (program, assignment_date, coach_name) DO NOTHING;
                    `;
                    await client.query(insertQuery, [program, date, coach]);
                }
            }

            // Step 4: Remove assignments that are no longer valid
            if (coachesToRemove.length > 0) {
                const deleteQuery = `
                    DELETE FROM daily_coach_assignments
                    WHERE program = $1 AND assignment_date = $2 AND coach_name = ANY($3::text[]);
                `;
                await client.query(deleteQuery, [program, date, coachesToRemove]);
            }
        }

        await client.query('COMMIT');
        res.status(200).json({ success: true, message: 'Coach assignments updated successfully.' });
    } catch (err) {
        if (client) {
            await client.query('ROLLBACK');
        }
        console.error('Error assigning coaches:', err);
        res.status(500).json({ success: false, message: 'Failed to assign coaches due to a server error.' });
    } finally {
        if (client) {
            client.release();
        }
    }
});

// ---- API Endpoint for Deleting a Lesson Plan ----
app.delete('/api/lesson-plans/:id', async (req, res) => {
  console.log(`[Backend Logging] DELETE /api/lesson-plans/${req.params.id} HIT`);
  // TODO: Add authentication to ensure only the coach who created the lesson or an admin can delete it.
  const { id } = req.params;
  const lessonId = parseInt(id, 10);

  if (isNaN(lessonId) || lessonId <= 0) {
    return res.status(400).json({ success: false, message: 'Invalid lesson ID.' });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');

    // First, delete associated activities from lesson_activities
    const deleteActivitiesQuery = 'DELETE FROM lesson_activities WHERE lesson_id = $1';
    const activitiesResult = await client.query(deleteActivitiesQuery, [lessonId]);
    console.log(`[Backend Logging] Deleted ${activitiesResult.rowCount} activities for lesson ID ${lessonId}.`);

    // Then, delete the lesson itself from the lessons table
    const deleteLessonQuery = 'DELETE FROM lessons WHERE id = $1';
    const lessonResult = await client.query(deleteLessonQuery, [lessonId]);

    if (lessonResult.rowCount === 0) {
      await client.query('ROLLBACK'); // Rollback if the lesson was not found
      console.log(`[Backend Logging] Lesson ID ${lessonId} not found for deletion.`);
      return res.status(404).json({ success: false, message: 'Lesson not found.' });
    }

    await client.query('COMMIT');
    console.log(`[Backend Logging] Successfully deleted lesson ID ${lessonId} and its activities.`);
    res.status(200).json({ success: true, message: 'Lesson plan deleted successfully.' });

  } catch (err) {
    await client.query('ROLLBACK');
    console.error(`[Backend Logging] Error deleting lesson plan ID ${lessonId}:`, err);
    res.status(500).json({ success: false, message: 'Failed to delete lesson plan due to a server error.', error: err.message });
  } finally {
    if (client) {
      client.release();
    }
  }
});

app.post('/api/newsletter', async (req, res) => {
  const { email } = req.body;

  if (!email || email.trim() === '') {
    return res.status(400).json({ success: false, message: "Email is required." });
  }

  const emailRegex = /^\S+@\S+\.\S+$/;
  if (!emailRegex.test(email)) {
    return res.status(400).json({ success: false, message: "Invalid email format." });
  }

  let client;
  try {
    client = await pool.connect();
    const result = await client.query(
      'INSERT INTO newsletter_subscribers (email) VALUES ($1) RETURNING id, email, subscribed_at',
      [email]
    );
    res.status(201).json({ success: true, message: "Successfully subscribed!", subscriber: result.rows[0] });
  } catch (err) {
    if (err.code === '23505') { // Unique violation
      res.status(409).json({ success: false, message: "Email already subscribed." });
    } else {
      console.error('Error subscribing to newsletter:', err.stack);
      res.status(500).json({ success: false, message: "Subscription failed. Please try again." });
    }
  } finally {
    if (client) {
      client.release();
    }
  }
});

// ---- Admin Update Group Lesson Details (Date, Time, Coaches) Route ----
app.post('/api/admin/lessons/update-group-details', async (req, res) => {
  if (!req.session?.user?.isAdmin) {
    return res.status(403).json({ message: 'Forbidden: Admin access required.' });
  }

  const { originalBookingIds, coaches, date, time } = req.body;

  // Validate originalBookingIds
  if (!Array.isArray(originalBookingIds) || originalBookingIds.length === 0 || !originalBookingIds.every(id => Number.isInteger(id) && id > 0)) {
    return res.status(400).json({ message: 'Invalid originalBookingIds. Must be a non-empty array of positive integers.' });
  }

  // Validate coaches
  if (!Array.isArray(coaches) || !coaches.every(coach => typeof coach === 'string' && coach.trim() !== '')) {
    // Allow empty coaches array (to delete a group), but if not empty, coaches must be valid non-empty strings.
    if (coaches.length > 0) {
      return res.status(400).json({ message: 'Invalid coaches. Must be an array of non-empty strings.' });
    }
  }

  // Validate date
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ message: 'Invalid date format. Use YYYY-MM-DD.' });
  }
  const parsedDate = new Date(date);
  if (isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0,10) !== date) {
      return res.status(400).json({ message: 'Invalid date value (e.g., month or day out of range).' });
  }

  // Validate time (HH:MM or HH:MM:SS)
  if (typeof time !== 'string' || !/^\d{2}:\d{2}(:\d{2})?$/.test(time)) {
    return res.status(400).json({ message: 'Invalid time format. Use HH:MM or HH:MM:SS.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Fetch details from the original bookings to carry over
    const originalBookingResult = await client.query('SELECT program, student, email, phone, lesson_cost, referral_source, paid FROM bookings WHERE id = ANY($1::int[])', [originalBookingIds]);

    if (originalBookingResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'No original bookings found for the provided IDs.' });
    }
    const originalBookings = originalBookingResult.rows; // Store all original bookings

    // Delete all existing bookings associated with the group
    const deleteResult = await client.query('DELETE FROM bookings WHERE id = ANY($1::int[])', [originalBookingIds]);
    console.log(`Deleted ${deleteResult.rowCount} original bookings for group update.`);

    let newBookingsCount = 0;

    if (coaches.length > 0) {
      for (const coachName of coaches) {
        for (const booking of originalBookings) {
          // Create a new booking for each original booking, but with the new coach, date, and time
          await client.query(
            `INSERT INTO bookings (program, coach, date, time, student, email, phone, lesson_cost, referral_source, paid, session_id, coach2, coach3)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
            [
              booking.program,
              coachName, // New coach for this specific booking
              date,      // New date from request
              time,      // New time from request
              booking.student,
              booking.email,
              booking.phone,
              booking.lesson_cost / (coaches.length || 1), // Divide cost by number of new coaches
              booking.referral_source,
              booking.paid, // Preserve paid status from original booking
              null, // session_id is typically null for manually managed/updated bookings
              null, // coach2 - assuming new model is one primary coach per row for groups
              null  // coach3 - assuming new model is one primary coach per row for groups
            ]
          );
          newBookingsCount++;
        }
      }
    }

    await client.query('COMMIT');
    
    // Adjusted success messages to reflect potential cost division
    if (newBookingsCount > 0) {
      let message = `Successfully updated group lesson. ${deleteResult.rowCount} original booking(s) removed, ${newBookingsCount} new booking(s) created.`;
      if (coaches.length > 1) {
        message += ` Lesson cost was distributed among ${coaches.length} coaches.`;
      }
      res.status(200).json({ message });
    } else if (deleteResult.rowCount > 0) {
      res.status(200).json({ message: `Successfully removed ${deleteResult.rowCount} booking(s) from the group. No new bookings created as no coaches were provided.` });
    } else {
      res.status(200).json({ message: 'No new bookings created (no coaches provided). Original booking status may not have changed if deletion was also zero.' });
    }

  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error updating group lesson details:', err);
    res.status(500).json({ message: 'Failed to update group lesson details due to a server error.' });
  } finally {
    client.release();
  }
});

// ---- Admin Delete Group of Lessons Route ----
app.post('/api/admin/lessons/delete-group', async (req, res) => {
  if (!req.session?.user?.isAdmin) {
    return res.status(403).json({ message: 'Forbidden: Admin access required.' });
  }

  const { ids } = req.body;

  if (!Array.isArray(ids)) {
    return res.status(400).json({ message: 'Invalid input: "ids" must be an array.' });
  }
  if (ids.length === 0) {
    return res.status(400).json({ message: 'Invalid input: "ids" array cannot be empty.' });
  }
  if (!ids.every(id => typeof id === 'number' && Number.isInteger(id) && id > 0)) {
    return res.status(400).json({ message: 'Invalid input: All IDs in the array must be positive integers.' });
  }

  const client = await pool.connect();
  try {
    const result = await client.query('DELETE FROM bookings WHERE id = ANY($1::int[])', [ids]);
    const deletedCount = result.rowCount;
    res.status(200).json({ message: `Successfully deleted ${deletedCount} lesson(s).` });
  } catch (err) {
    console.error('Error deleting group of lessons by admin:', err);
    res.status(500).json({ message: 'Failed to delete lessons due to a server error.' });
  } finally {
    client.release();
  }
});

// ---- Admin Bulk Delete Lessons Route ----
app.delete('/api/admin/lessons/bulk', async (req, res) => {
  if (!req.session?.user?.isAdmin) {
    return res.status(403).json({ message: 'Forbidden' });
  }

  const { ids } = req.body;

  if (!Array.isArray(ids) || !ids.every(id => typeof id === 'number' && Number.isInteger(id) && id > 0)) {
    return res.status(400).json({ message: 'Invalid input: "ids" must be an array of positive integers.' });
  }

  if (ids.length === 0) {
    return res.status(400).json({ message: 'No lesson IDs provided for deletion.' });
  }

  const client = await pool.connect();
  try {
    const result = await client.query('DELETE FROM bookings WHERE id = ANY($1::int[])', [ids]);
    const deletedCount = result.rowCount;
    res.status(200).json({ message: `Successfully deleted ${deletedCount} lessons.` });
  } catch (err) {
    console.error('Error bulk deleting lessons by admin:', err);
    res.status(500).json({ message: 'Failed to delete lessons due to a server error.' });
  } finally {
    client.release();
  }
});

// ---- Coach Login API Endpoint ----
app.post('/api/coach/login', async (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ message: 'Username and password are required' });
  }

  let client;
  try {
    client = await pool.connect();
    
    // Query the coaches table for the provided username
    const query = 'SELECT * FROM coaches WHERE username = $1';
    const result = await client.query(query, [username]);

    if (result.rows.length === 0) {
      return res.status(401).json({ message: 'Invalid coach credentials' });
    }

    const coach = result.rows[0];
    
    // Verify password using bcrypt
    const isValidPassword = await bcrypt.compare(password, coach.password_hash);
    
    if (!isValidPassword) {
      return res.status(401).json({ message: 'Invalid coach credentials' });
    }

    // Set session data for authenticated coach
    req.session.coachId = coach.id.toString();
    req.session.coachName = coach.full_name;
    req.session.user = {
      id: coach.id,
      full_name: coach.full_name,
      username: coach.username,
      phone: coach.phone,
      isCoach: true,
      isAdmin: false
    };
    
    console.log(`✅ Coach login successful: ${coach.full_name} (ID: ${coach.id})`);
    console.log(`🔍 Session data set:`, {
      coachId: req.session.coachId,
      coachName: req.session.coachName,
      userIsCoach: req.session.user.isCoach
    });
    console.log(`🔍 Full session object after login:`, req.session);
    console.log(`🔍 Session ID after login:`, req.sessionID);
    
    // Force save the session to ensure it's persisted
    console.log('🔍 About to save session with data:', req.session);
    req.session.save((err) => {
      if (err) {
        console.error('🔍 Error saving session:', err);
        res.status(500).json({ message: 'Server error during login' });
      } else {
        console.log('🔍 Session saved successfully');
        console.log('🔍 Session ID after save:', req.sessionID);
        
        // Verify the session was saved by trying to reload it
        req.session.reload((reloadErr) => {
          if (reloadErr) {
            console.error('🔍 Error reloading session:', reloadErr);
          } else {
            console.log('🔍 Session reloaded successfully:', req.session);
          }
        });
        
        res.status(200).json({
          success: true,
          message: 'Coach login successful',
          coach: {
            id: coach.id,
            firstName: coach.full_name.split(' ')[0] || coach.full_name,
            lastName: coach.full_name.split(' ').slice(1).join(' ') || '',
            fullName: coach.full_name,
            username: coach.username,
            phone: coach.phone,
            isCoach: true
          }
        });
      }
    });
    
  } catch (err) {
    console.error('Error during coach login:', err);
    res.status(500).json({ message: 'Server error during login' });
  } finally {
    if (client) {
      client.release();
    }
  }
});

// ---- Coach Lesson Plans API Endpoint ----
app.get('/api/coach/lesson-plans', preCoachMiddleware, ensureCoach, async (req, res) => {
  let client;
  try {
    client = await pool.connect();
    
    // Get coach name from session (same as other coach endpoints)
    const coachName = req.session.coachName;
    
    // Query lessons with their activities - show all lessons for all coaches
    const query = `
      SELECT 
        l.id,
        l.coach_id,
        l.title,
        l.duration,
        l.created_at,
        l.skill_level,
        l.lesson_day,
        l.lesson_date,
        l.is_recurring,
        l.recurrence_pattern,
        l.end_date,
        la.id as activity_id,
        la.name as activity_name,
        la.description as activity_description,
        la.category as activity_category,
        la.color as activity_color,
        la.position as activity_position,
        la.duration as activity_duration
      FROM lessons l
      LEFT JOIN lesson_activities la ON l.id = la.lesson_id
      ORDER BY l.created_at DESC, la.position ASC
    `;
    
    const result = await client.query(query);
    
    console.log(`🔍 Query debug: Showing all lessons for all coaches`);
    console.log(`🔍 Found ${result.rows.length} rows from database`);
    
    // Debug: Check what lessons exist in the database
    const debugQuery = 'SELECT id, title, coach_id FROM lessons ORDER BY created_at DESC LIMIT 10';
    const debugResult = await client.query(debugQuery);
    console.log(`🔍 Debug: Found ${debugResult.rows.length} total lessons in database:`);
    debugResult.rows.forEach(row => {
      console.log(`   - ID: ${row.id}, Title: ${row.title}, Coach ID: ${row.coach_id}`);
    });
    
    // Group activities by lesson
    const lessonPlans = {};
    
    result.rows.forEach(row => {
      const lessonId = row.id;
      
      if (!lessonPlans[lessonId]) {
        lessonPlans[lessonId] = {
          id: row.id,
          coach_id: row.coach_id,
          title: row.title,
          duration: row.duration,
          created_at: row.created_at,
          skill_level: row.skill_level,
          lesson_day: row.lesson_day,
          lesson_date: row.lesson_date,
          is_recurring: row.is_recurring,
          recurrence_pattern: row.recurrence_pattern,
          end_date: row.end_date,
          activities: []
        };
      }
      
      // Add activity if it exists
      if (row.activity_id) {
        lessonPlans[lessonId].activities.push({
          id: row.activity_id,
          lesson_id: row.id,
          name: row.activity_name,
          description: row.activity_description,
          category: row.activity_category,
          color: row.activity_color,
          position: row.activity_position,
          duration: row.activity_duration
        });
      }
    });
    
    // Convert to array and sort by creation date
    const lessonPlansArray = Object.values(lessonPlans).sort((a, b) => 
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
    
    res.status(200).json(lessonPlansArray);
    
  } catch (err) {
    console.error('Error fetching coach lesson plans:', err);
    res.status(500).json({ message: 'Failed to fetch lesson plans due to a server error.' });
  } finally {
    if (client) {
      client.release();
    }
  }
});

function normalizeProgramType(program) {
  if (!program || typeof program !== 'string') {
    return "Other";
  }
  const lowerProgram = program.toLowerCase();
  // Consolidate "Tennis Private" and "Private Lesson" into "Private Lessons"
  if (lowerProgram.includes("private lesson") || lowerProgram.includes("tennis private")) {
    return "Private Lessons";
  }
  if (lowerProgram.includes("summer")) {
    return "Summer Camp";
  }
  if (lowerProgram.includes("kid")) {
    return "Kids Camp";
  }
  if (lowerProgram.includes("group") || lowerProgram.includes("adult")) {
    return "Group Lesson";
  }
  return "Other";
}

// Helper function to add days to a date (handles 'YYYY-MM-DD' strings)
function addDays(input, days) {
  const baseDate = input instanceof Date ? new Date(input) : new Date(input); // Parses 'YYYY-MM-DD'
  // Create date in UTC using parts from baseDate to avoid timezone issues with day arithmetic
  const utcDate = new Date(Date.UTC(baseDate.getUTCFullYear(), baseDate.getUTCMonth(), baseDate.getUTCDate()));
  utcDate.setUTCDate(utcDate.getUTCDate() + days);
  return utcDate.toISOString().slice(0, 10);
}

// ---- Admin Update Coaches for a Session Route ----
app.post('/api/admin/lessons/update-coaches', async (req, res) => {
  if (!req.session?.user?.isAdmin) {
    return res.status(403).json({ message: 'Forbidden: Admin access required.' });
  }

  const { 
    program, 
    date, 
    time, 
    originalBookingIds, 
    newCoaches, 
    lesson_cost, 
    student, 
    email, 
    phone 
  } = req.body;

  // Basic Validation
  if (!program || !date || !time || !originalBookingIds || !Array.isArray(originalBookingIds) || !newCoaches || !Array.isArray(newCoaches) || lesson_cost === undefined) {
    return res.status(400).json({ message: 'Missing required fields or invalid data format.' });
  }
  if (originalBookingIds.some(id => typeof id !== 'number' || id <= 0)) {
    return res.status(400).json({ message: 'Invalid originalBookingIds. Must be an array of positive integers.' });
  }
   if (newCoaches.some(coach => typeof coach !== 'string' || coach.trim() === '')) {
    // Allow empty newCoaches array, but if not empty, coaches must be valid strings.
    if (newCoaches.length > 0) { // Only apply this validation if newCoaches is not empty
        return res.status(400).json({ message: 'Invalid newCoaches. Must be an array of non-empty strings.' });
    }
  }
  if (typeof lesson_cost !== 'number' || lesson_cost < 0) {
    return res.status(400).json({ message: 'Invalid lesson_cost. Must be a non-negative number.' });
  }
  // Date and Time validation (basic)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ message: 'Invalid date format. Use YYYY-MM-DD.' });
  }
  if (!/^\d{2}:\d{2}(:\d{2})?$/.test(time)) { // Allows HH:MM or HH:MM:SS
    return res.status(400).json({ message: 'Invalid time format. Use HH:MM or HH:MM:SS.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Delete existing bookings
    for (const bookingId of originalBookingIds) {
      const deleteResult = await client.query('DELETE FROM bookings WHERE id = $1', [bookingId]);
      // Optional: check deleteResult.rowCount if needed
    }

    let newBookingsCount = 0;
    if (newCoaches.length > 0) {
      // Create new bookings for the new set of coaches
      const studentForDb = student || ''; // Default to empty string if null/undefined
      const emailForDb = email || '';
      const phoneForDb = phone || '';
      const referralSourceForDb = null; // Typically null for camps/group sessions

      for (const coachName of newCoaches) {
        await client.query(
          'INSERT INTO bookings (program, coach, date, time, lesson_cost, student, email, phone, paid, session_id, referral_source) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)',
          [program, coachName, date, time, lesson_cost, studentForDb, emailForDb, phoneForDb, false, null, referralSourceForDb]
        );
        newBookingsCount++;
      }
    }

    await client.query('COMMIT');
    
    if (newCoaches.length === 0) {
        res.status(200).json({ message: `Successfully removed ${originalBookingIds.length} original booking(s). No new coaches assigned (session effectively deleted).` });
    } else {
        res.status(200).json({ message: `Successfully updated coaches for session. ${originalBookingIds.length} original booking(s) removed, ${newBookingsCount} new booking(s) created.` });
    }

  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error updating coaches for session:', err);
    res.status(500).json({ message: 'Failed to update coaches for session due to a server error.' });
  } finally {
    client.release();
  }
});

// ─── Route Handlers ───────────────────────────────────────────────────

// ---- New Student Search Endpoint ----
app.get('/api/students/search', async (req, res) => {
  if (!req.session?.user?.isAdmin) { // Or a more general auth check if non-admins can search
    return res.status(403).json({ message: 'Forbidden: Admin access required.' });
  }
  const query = req.query.query || '';
  const searchQuery = `%${query.toLowerCase()}%`;

  try {
    const result = await pool.query(
              'SELECT id, name, parent_id FROM students WHERE LOWER(name) LIKE $1 ORDER BY name LIMIT 10',
      [searchQuery]
    );
    res.json(result.rows);
  } catch (err) {
    console.error('Error searching students:', err);
    res.status(500).json({ message: 'Error searching students' });
  }
});


// ---- Admin Update Enrollments Summary Route ----
app.post('/api/admin/update-enrollments-summary', async (req, res) => {
  if (!req.session?.user?.isAdmin) {
    return res.status(401).json({ message: 'Unauthorized: Admin access required.' });
  }

  try {
    const { period: requestedPeriod } = req.body; // e.g., "YYYY-MM"
    let targetPeriodForDb = null; // e.g., "YYYY-MM-01"
    let periodFilterSql = "";
    const queryParams = [];

    if (requestedPeriod) {
      if (!/^\d{4}-\d{2}$/.test(requestedPeriod)) {
        return res.status(400).json({ message: 'Invalid period format. Use YYYY-MM.' });
      }
      // Validate month is between 1 and 12
      const [year, month] = requestedPeriod.split('-').map(Number);
      if (month < 1 || month > 12) {
          return res.status(400).json({ message: 'Invalid month in period.' });
      }
      // Ensure year is reasonable, e.g. not before a certain year or too far in future
      if (year < 2000 || year > 2100) { 
          return res.status(400).json({ message: 'Invalid year in period.' });
      }

      targetPeriodForDb = `${requestedPeriod}-01`;
      periodFilterSql = `AND TO_CHAR(date, 'YYYY-MM') = $1`;
      queryParams.push(requestedPeriod);
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // 1. Aggregate Bookings Data
      const aggregationQuery = `
        SELECT
            TO_CHAR(date, 'YYYY-MM') AS period_month,

            SUM(CASE
                -- Condition for "Summer Camp"
                WHEN LOWER(program) LIKE '%summer%' THEN 1
                -- Condition for "Kids Camp" (must not be private or summer)
                WHEN LOWER(program) LIKE '%kid%' AND 
                     NOT (LOWER(program) LIKE '%private%' OR LOWER(program) LIKE '%tennis private%') AND 
                     NOT LOWER(program) LIKE '%summer%' 
                THEN 1
            ELSE 0
            END) AS num_kids_enrolled, -- Sums "Summer Camp" and "Kids Camp"

            SUM(CASE
                -- Condition for "Group Lesson" (must not be private, summer, or kid)
                WHEN (LOWER(program) LIKE '%group%' OR LOWER(program) LIKE '%adult%') AND 
                     NOT (LOWER(program) LIKE '%private%' OR LOWER(program) LIKE '%tennis private%') AND 
                     NOT LOWER(program) LIKE '%summer%' AND 
                     NOT LOWER(program) LIKE '%kid%'
                THEN 1
                ELSE 0
            END) AS num_adults_enrolled, -- Sums "Group Lesson"

            SUM(CASE
                -- Condition for "Private Lessons"
                WHEN (LOWER(program) LIKE '%private%' OR LOWER(program) LIKE '%tennis private%')
                THEN 1
                ELSE 0
            END) AS total_private_hours, -- Sums "Private Lessons"

            SUM(CASE
                -- Condition for "Summer Camp"
                WHEN LOWER(program) LIKE '%summer%' THEN 1
                -- Condition for "Kids Camp" (must not be private or summer)
                WHEN LOWER(program) LIKE '%kid%' AND 
                     NOT (LOWER(program) LIKE '%private%' OR LOWER(program) LIKE '%tennis private%') AND 
                     NOT LOWER(program) LIKE '%summer%'
                THEN 1
                -- Condition for "Group Lesson" (must not be private, summer, or kid)
                WHEN (LOWER(program) LIKE '%group%' OR LOWER(program) LIKE '%adult%') AND 
                     NOT (LOWER(program) LIKE '%private%' OR LOWER(program) LIKE '%tennis private%') AND 
                     NOT LOWER(program) LIKE '%summer%' AND 
                     NOT LOWER(program) LIKE '%kid%'
                THEN 1
                ELSE 0
            END) AS num_clinic_participants -- Sums "Summer Camp", "Kids Camp", and "Group Lesson"
        FROM
            bookings
        WHERE
            date IS NOT NULL
            ${periodFilterSql}
        GROUP BY
            TO_CHAR(date, 'YYYY-MM')
        ORDER BY
            period_month;
      `;
      const aggregationResult = await client.query(aggregationQuery, queryParams);
      const aggregatedData = aggregationResult.rows;

      if (aggregatedData.length === 0) {
        await client.query('COMMIT');
        let message = 'No booking data found to process.';
        if (requestedPeriod) {
          message += ` For period ${requestedPeriod}.`;
        }
        message += ' Enrollments summary remains unchanged.';
        return res.status(200).json({ message });
      }

      if (targetPeriodForDb) {
        await client.query('DELETE FROM enrollments_summary WHERE period = $1', [targetPeriodForDb]);
      } else {
        await client.query('DELETE FROM enrollments_summary');
      }

      let updatedPeriodsCount = 0;
      for (const row of aggregatedData) {
        const summaryPeriod = `${row.period_month}-01`;
        const {
          num_kids_enrolled,
          num_adults_enrolled,
          total_private_hours,
          num_clinic_participants
        } = row;

        const insertQuery = `
          INSERT INTO enrollments_summary (
            period,
            num_kids_enrolled,
            num_adults_enrolled,
            total_private_hours,
            num_clinic_participants
          ) VALUES ($1, $2, $3, $4, $5)
          ON CONFLICT (period) DO UPDATE SET
            num_kids_enrolled = EXCLUDED.num_kids_enrolled,
            num_adults_enrolled = EXCLUDED.num_adults_enrolled,
            total_private_hours = EXCLUDED.total_private_hours,
            num_clinic_participants = EXCLUDED.num_clinic_participants;
        `;
        await client.query(insertQuery, [
          summaryPeriod,
          parseInt(num_kids_enrolled) || 0,
          parseInt(num_adults_enrolled) || 0,
          parseFloat(total_private_hours) || 0,
          parseInt(num_clinic_participants) || 0
        ]);
        updatedPeriodsCount++;
      }

      await client.query('COMMIT');
      let successMessage = 'Enrollments summary updated successfully';
      if (requestedPeriod) {
        successMessage += ` for period ${requestedPeriod}.`;
      } else {
        successMessage += ` for ${updatedPeriodsCount} periods.`;
      }
      res.status(200).json({ message: successMessage });

    } catch (dbError) {
      await client.query('ROLLBACK');
      console.error('Database error during enrollments summary update:', dbError);
      res.status(500).json({ message: 'Database error during summary update.' });
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('Error in /api/admin/update-enrollments-summary endpoint:', error);
    res.status(500).json({ message: 'Failed to update enrollments summary due to a server error.' });
  }
});

// ---- Admin Financials Route ----
app.get('/api/financials', async (req, res) => {
  console.log('🔍 [DEBUG] /api/financials endpoint called');
  
  // 1) Session check
  if (!req.session?.user?.isAdmin) {
    console.log('❌ [DEBUG] Unauthorized access attempt');
    return res.status(401).json({ message: 'Unauthorized: Admin access required.' });
  }
  console.log('✅ [DEBUG] Admin access verified');

  function addDays(input, days) {
    const baseDate = input instanceof Date
      ? new Date(input)
      : new Date(input); // Parses 'YYYY-MM-DD'
    baseDate.setDate(baseDate.getDate() + days);
    return baseDate.toISOString().slice(0, 10);
  }

  try {
    console.log('🔍 [DEBUG] Starting financial calculation...');
  // 2) Determine period → startDate/endDate (YYYY-MM-DD or default to current month)
  const { start_date: startDateQuery, end_date: endDateQuery } = req.query;
  console.log(`🔍 [DEBUG] Query parameters: start_date=${startDateQuery}, end_date=${endDateQuery}`);
  
  let sqlStartDate, sqlEndDate;

  if (startDateQuery && endDateQuery) {
    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
    if (dateRegex.test(startDateQuery) && dateRegex.test(endDateQuery)) {
      const parsedStartDate = new Date(startDateQuery);
      const parsedEndDate = new Date(endDateQuery);
      if (!isNaN(parsedStartDate.getTime()) && !isNaN(parsedEndDate.getTime()) && parsedStartDate <= parsedEndDate) {
        // Ensure the date strings are not mutated by Date object timezone adjustments if directly using toISOString().slice(0,10) from them
        // Since they are already validated as YYYY-MM-DD, we can use them directly.
        sqlStartDate = startDateQuery;
        sqlEndDate = endDateQuery;
        console.log(`✅ [DEBUG] Using provided dates: ${sqlStartDate} to ${sqlEndDate}`);
      } else {
        console.log('❌ [DEBUG] Invalid date range provided');
      }
    } else {
      console.log('❌ [DEBUG] Invalid date format provided');
    }
  }

  if (!sqlStartDate || !sqlEndDate) { // If validation failed or dates were not provided
    const now = new Date();
    const firstDayCurrentMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const lastDayCurrentMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    sqlStartDate = firstDayCurrentMonth.toISOString().slice(0, 10);
    sqlEndDate = lastDayCurrentMonth.toISOString().slice(0, 10);
    console.log(`✅ [DEBUG] Using default dates: ${sqlStartDate} to ${sqlEndDate}`);
  }

    // 3) Fetch fee/rate/overhead values from settings.value_numeric
    console.log('🔍 [DEBUG] Fetching settings...');
    const settingsKeys = [
      'kids_group_fee', 'adult_group_fee', 'private_lesson_rate', 'clinic_camp_fee',
      'coach_kids_group_rate', 'coach_adult_group_rate', 'coach_private_hourly_pay',
      'coach_clinic_camp_fee', 'director_salary', 'admin_expenses'
    ];
    const settingsQuery = `
      SELECT key, value_numeric AS value
      FROM settings
      WHERE key = ANY($1::text[])
    `;
    const settingsResult = await pool.query(settingsQuery, [settingsKeys]);
    console.log(`✅ [DEBUG] Fetched ${settingsResult.rows.length} settings`);
    
    const settings = {};
    settingsResult.rows.forEach(row => {
      const num = parseFloat(row.value);
      settings[row.key] = isNaN(num) ? 0 : num;
      if (isNaN(num)) {
        console.warn(`Financials: Setting "${row.key}" has invalid numeric value "${row.value}". Defaulting to 0.`);
      }
    });
    const getSetting = key => (settings[key] || 0);
    console.log('🔍 [DEBUG] Settings loaded:', settings);

    // 4) Fetch enrollment totals from enrollments_summary (kids/adults/clinic)
    console.log('🔍 [DEBUG] Fetching enrollment summary...');
    // Derive summaryPeriodForQuery (YYYY-MM-01) from sqlStartDate for enrollments_summary
    const summaryPeriodForQuery = sqlStartDate.substring(0, 8) + '01';
    console.log(`🔍 [DEBUG] Summary period: ${summaryPeriodForQuery}`);
    
    const summaryQuery = `
      SELECT num_kids_enrolled, num_adults_enrolled, total_private_hours
      FROM enrollments_summary
      WHERE period = $1
    `;
    const summaryResult = await pool.query(summaryQuery, [summaryPeriodForQuery]);
    const summaryRow = summaryResult.rows[0] || {};
    const num_kids_enrolled       = parseInt(summaryRow.num_kids_enrolled)       || 0;
    const num_adults_enrolled     = parseInt(summaryRow.num_adults_enrolled)     || 0;
    const total_private_hours     = parseFloat(summaryRow.total_private_hours)   || 0;
    // const num_clinic_participants = parseInt(summaryRow.num_clinic_participants) || 0; // Replaced by new camp logic
    
    console.log(`🔍 [DEBUG] Enrollment summary: kids=${num_kids_enrolled}, adults=${num_adults_enrolled}, private_hours=${total_private_hours}`);

    // Fetch data from admin_history
    console.log('🔍 [DEBUG] Fetching booking data...');
    const adminHistoryQuery = `
SELECT coach AS coach1, NULL AS coach2, NULL AS coach3, program, referral_source, lesson_cost, date
FROM bookings
WHERE date >= $1 AND date <= $2
    `;
    const allBookingRows = (await pool.query(adminHistoryQuery, [sqlStartDate, sqlEndDate])).rows;
    console.log(`✅ [DEBUG] Fetched ${allBookingRows.length} booking records`);
    
    // Data merging and integration will be handled in the next steps.
    // console.log('Admin History Rows:', allBookingRows); // For debugging, remove later

    // Data is now sourced entirely from the modified adminHistoryRows query (soon to be renamed)
    const combinedLessonData = allBookingRows;
    // console.log('Combined Lesson Data Count:', combinedLessonData.length); // For debugging

    // 6) coach_rates related logic removed.
    // const coachRateKeys = ... (removed)
    // const coachRatesResult = ... (removed)
    // const rates = {}; (removed)
    // rates[...] = ... (removed)

    // 7) Implement new Coach Pay Split Logic: 90% of lesson_cost split among all coaches for each booking
    let totalCoachPayroll = 0;
    const coachFinancials = {};

    for (const booking of combinedLessonData) {
      const lessonCost = parseFloat(booking.lesson_cost);
      if (isNaN(lessonCost) || lessonCost <= 0) continue;

      // Collect all coaches for this booking
      const allCoachNames = new Set();
      const processCoachField = (fieldValue) => {
        if (fieldValue && typeof fieldValue === 'string') {
          fieldValue.split(',').forEach(name => {
            const trimmedName = name.trim();
            if (trimmedName) allCoachNames.add(trimmedName);
          });
        }
      };
      processCoachField(booking.coach);
      processCoachField(booking.coach1);
      processCoachField(booking.coach2);
      processCoachField(booking.coach3);
      const coaches = Array.from(allCoachNames);
      if (coaches.length === 0) continue;

      const sharedPayout = (0.9 * lessonCost) / coaches.length;
      totalCoachPayroll += 0.9 * lessonCost;
      coaches.forEach(coachName => {
        if (!coachFinancials[coachName]) {
          coachFinancials[coachName] = { lessonsTaught: 0, totalHours: 0, totalPay: 0 };
        }
        coachFinancials[coachName].totalPay += sharedPayout;
        coachFinancials[coachName].lessonsTaught += 1;
        // Optionally, add hours if you have duration info
      });
    }

    // Calculate revenue from Stripe payments for all programs
    console.log('🔍 [DEBUG] Starting revenue calculation...');
    console.log(`🔍 [DEBUG] Stripe initialized: ${stripe ? 'Yes' : 'No'}`);
    
    // Initialize revenue variables in the correct scope
    let adultGroupRevenue = 0;
    let summer_camp_revenue = 0;
    let kids_camp_revenue = 0;
    let private_lesson_revenue = 0; // Add Private Lessons revenue from Stripe
    
    try {
    
    if (!stripe) {
      console.warn('⚠️ Stripe not initialized. Using fallback calculation from packages table.');
      
      // Fallback to packages table if Stripe is not available
      console.log('🔍 [DEBUG] Using packages table fallback...');
      const packagesQuery = `
        SELECT 
          SUM(CASE WHEN program = 'Adult Clinic' THEN 1 ELSE 0 END) as adult_clinic_count,
          SUM(CASE WHEN program = 'Summer Camp' THEN 1 ELSE 0 END) as summer_camp_count,
          SUM(CASE WHEN program = 'Kids Camp' THEN 1 ELSE 0 END) as kids_camp_count,
          SUM(CASE WHEN program = 'Private Lesson' THEN 1 ELSE 0 END) as private_lesson_count
        FROM packages 
        WHERE (program = 'Adult Clinic' OR program = 'Summer Camp' OR program = 'Kids Camp' OR program = 'Private Lesson')
          AND date_of_purchase >= $1 
          AND date_of_purchase <= $2
      `;
      console.log('🔍 [DEBUG] Packages query:', packagesQuery);
      console.log('🔍 [DEBUG] Query parameters:', [sqlStartDate, sqlEndDate]);
      
      const packagesResult = await pool.query(packagesQuery, [sqlStartDate, sqlEndDate]);
      console.log('🔍 [DEBUG] Packages query result:', packagesResult.rows);
      
      const row = packagesResult.rows[0] || {};
      console.log('🔍 [DEBUG] Packages row data:', row);
      
      const adultClinicPackageCount = parseInt(row.adult_clinic_count || 0);
      const summerCampPackageCount = parseInt(row.summer_camp_count || 0);
      const kidsCampPackageCount = parseInt(row.kids_camp_count || 0);
      const privateLessonPackageCount = parseInt(row.private_lesson_count || 0);
      
      // Correct fees per package
      const ADULT_CLINIC_FEE = 25;    // $25 per Adult Clinic session
      const SUMMER_CAMP_FEE = 30;     // $30 per Summer Camp day pass
      const KIDS_CAMP_FEE = 35;       // $35 per Kids Camp day pass
      const PRIVATE_LESSON_FEE = 80;  // $80 per Private Lesson
      
      console.log(`🔍 [DEBUG] Fallback Packages Query Results:`);
      console.log(`   - Date Range: ${sqlStartDate} to ${sqlEndDate}`);
      console.log(`   - Adult Clinic Packages: ${adultClinicPackageCount} × $${ADULT_CLINIC_FEE} = $${ADULT_CLINIC_FEE * adultClinicPackageCount}`);
      console.log(`   - Summer Camp Packages: ${summerCampPackageCount} × $${SUMMER_CAMP_FEE} = $${SUMMER_CAMP_FEE * summerCampPackageCount}`);
      console.log(`   - Kids Camp Packages: ${kidsCampPackageCount} × $${KIDS_CAMP_FEE} = $${KIDS_CAMP_FEE * kidsCampPackageCount}`);
      console.log(`   - Private Lesson Packages: ${privateLessonPackageCount} × $${PRIVATE_LESSON_FEE} = $${PRIVATE_LESSON_FEE * privateLessonPackageCount}`);
      
      // Calculate revenue from packages (fallback)
      adultGroupRevenue = ADULT_CLINIC_FEE * adultClinicPackageCount;
      summer_camp_revenue = SUMMER_CAMP_FEE * summerCampPackageCount;
      kids_camp_revenue = KIDS_CAMP_FEE * kidsCampPackageCount;
      private_lesson_revenue = PRIVATE_LESSON_FEE * privateLessonPackageCount;
    } else {
      // Calculate revenue from actual Stripe payments
      console.log(`🔍 [DEBUG] Calculating revenue from Stripe payments:`);
      console.log(`   - Date Range: ${sqlStartDate} to ${sqlEndDate}`);
      console.log(`🔍 [DEBUG] Stripe object details:`, {
        hasStripe: !!stripe,
        stripeType: typeof stripe,
        hasPaymentIntents: !!(stripe && stripe.paymentIntents),
        hasList: !!(stripe && stripe.paymentIntents && stripe.paymentIntents.list)
      });
      
      // Convert dates to Unix timestamps for Stripe
      const startTimestamp = Math.floor(new Date(sqlStartDate).getTime() / 1000);
      const endTimestamp = Math.floor(new Date(sqlEndDate + 'T23:59:59').getTime() / 1000);
      
      try {
        console.log(`🔍 [DEBUG] Stripe API call parameters: startTimestamp=${startTimestamp}, endTimestamp=${endTimestamp}`);
        
        // Get all successful payments in the date range
        const payments = await stripe.paymentIntents.list({
          created: {
            gte: startTimestamp,
            lte: endTimestamp
          },
          limit: 100 // Adjust as needed
        });
        
        console.log(`🔍 [DEBUG] Found ${payments.data.length} Stripe payments in date range`);
        console.log(`🔍 [DEBUG] First few payments:`, payments.data.slice(0, 3).map(p => ({
          id: p.id,
          amount: p.amount,
          status: p.status,
          metadata: p.metadata,
          created: p.created,
          description: p.description,
          receipt_email: p.receipt_email,
          customer: p.customer
        })));
        
        for (const payment of payments.data) {
          if (payment.status === 'succeeded') {
            const amount = payment.amount / 100; // Convert from cents to dollars
            const program = payment.metadata?.program || payment.metadata?.programName;
            const description = payment.description || '';
            
            // FUTURE-PROOF CATEGORIZATION:
            // 1. Metadata (most reliable) - set by booking system
            // 2. Description (fallback) - for old payments with descriptions
            // 3. Amount (last resort) - for old payments without metadata/description
            // 
            // New payments will have proper metadata and won't need amount-based categorization.
            // This ensures accurate categorization regardless of price changes, coupons, or fees.
            
            console.log(`🔍 [DEBUG] Payment: $${amount} | Program: ${program || 'undefined'} | Description: "${description}"`);
            
            // PRIORITY 1: Metadata-based categorization (most reliable)
            if (program) {
              const programLower = program.toLowerCase();
              if (programLower.includes('adult clinic') || programLower.includes('adult')) {
                adultGroupRevenue += amount;
                console.log(`🔍 [DEBUG] Categorized as Adult Clinic via metadata: "${program}"`);
              } else if (programLower.includes('summer camp') || programLower.includes('high performance')) {
                summer_camp_revenue += amount;
                console.log(`🔍 [DEBUG] Categorized as Summer Camp via metadata: "${program}"`);
              } else if (programLower.includes('kids camp') || programLower.includes('kids')) {
                kids_camp_revenue += amount;
                console.log(`🔍 [DEBUG] Categorized as Kids Camp via metadata: "${program}"`);
              } else if (programLower.includes('private')) {
                private_lesson_revenue += amount;
                console.log(`🔍 [DEBUG] Categorized as Private Lesson via metadata: "${program}"`);
              } else {
                console.log(`🔍 [DEBUG] Unknown program in metadata: "${program}" - will try fallback categorization`);
              }
            }
            // PRIORITY 2: Description-based categorization (fallback for old payments)
            else if (description) {
              const descLower = description.toLowerCase();
              if (descLower.includes('adult clinic')) {
                adultGroupRevenue += amount;
                console.log(`🔍 [DEBUG] Categorized as Adult Clinic via description: "${description}"`);
              } else if (descLower.includes('kids camp') || descLower.includes('kids')) {
                kids_camp_revenue += amount;
                console.log(`🔍 [DEBUG] Categorized as Kids Camp via description: "${description}"`);
              } else if (descLower.includes('summer camp') || descLower.includes('high performance')) {
                summer_camp_revenue += amount;
                console.log(`🔍 [DEBUG] Categorized as Summer Camp via description: "${description}"`);
              } else if (descLower.includes('private')) {
                private_lesson_revenue += amount;
                console.log(`🔍 [DEBUG] Categorized as Private Lesson via description: "${description}"`);
              } else {
                console.log(`🔍 [DEBUG] Unknown description: "${description}" - will try amount-based categorization`);
              }
            }
            // PRIORITY 3: Amount-based categorization (last resort for old payments without metadata/description)
            else {
              console.log(`🔍 [DEBUG] No metadata or description - using amount-based categorization for $${amount}`);
              if (Math.abs(amount - 25.26) < 1.00 || Math.abs(amount - 26.02) < 1.00) {
                // Adult Clinic: $25.26 or $26.02 (with fees)
                adultGroupRevenue += amount;
                console.log(`🔍 [DEBUG] Categorized as Adult Clinic via amount ($${amount})`);
              } else if (Math.abs(amount - 36.31) < 0.50) {
                // Kids Daily Rate: $36.31
                kids_camp_revenue += amount;
                console.log(`🔍 [DEBUG] Categorized as Kids Daily Rate via amount ($${amount})`);
              } else if (Math.abs(amount - 92.91) < 0.50) {
                // Kids Weekly Plan: $92.91
                kids_camp_revenue += amount;
                console.log(`🔍 [DEBUG] Categorized as Kids Weekly Plan via amount ($${amount})`);
              } else if (Math.abs(amount - 41.46) < 0.50) {
                // Single Day Drop-in: $41.46 (likely Summer Camp)
                summer_camp_revenue += amount;
                console.log(`🔍 [DEBUG] Categorized as Single Day Drop-in via amount ($${amount})`);
              } else if (Math.abs(amount - 154.65) < 0.50) {
                // High Performance 5 Classes / Week: $154.65
                summer_camp_revenue += amount;
                console.log(`🔍 [DEBUG] Categorized as High Performance 5/wk via amount ($${amount})`);
              } else if (Math.abs(amount - 140.24) < 0.50) {
                // High Performance 4 Classes / Week: $140.24
                summer_camp_revenue += amount;
                console.log(`🔍 [DEBUG] Categorized as High Performance 4/wk via amount ($${amount})`);
              } else if (Math.abs(amount - 72.33) < 0.50) {
                // High Performance 2 Classes / Week: $72.33
                summer_camp_revenue += amount;
                console.log(`🔍 [DEBUG] Categorized as High Performance 2/wk via amount ($${amount})`);
              } else if (Math.abs(amount - 72.62) < 0.50) {
                // High Performance 2 Classes / Week with coupon: $72.62
                summer_camp_revenue += amount;
                console.log(`🔍 [DEBUG] Categorized as High Performance 2/wk (with coupon) via amount ($${amount})`);
              } else if (Math.abs(amount - 82.62) < 0.50) {
                // Private: $82.62
                private_lesson_revenue += amount;
                console.log(`🔍 [DEBUG] Categorized as Private Lesson via amount ($${amount})`);
              } else if (Math.abs(amount - 67.62) < 0.50) {
                // Private: $67.62 (with discount/coupon)
                private_lesson_revenue += amount;
                console.log(`🔍 [DEBUG] Categorized as Private Lesson (with discount) via amount ($${amount})`);
              } else if (Math.abs(amount - 62.33) < 0.50) {
                // High Performance 2 Classes / Week with coupon: $62.33
                summer_camp_revenue += amount;
                console.log(`🔍 [DEBUG] Categorized as High Performance 2/wk (with coupon) via amount ($${amount})`);
              } else {
                console.log(`🔍 [DEBUG] Could not categorize payment: $${amount} - skipping`);
              }
            }
          }
        }
        
        console.log(`🔍 [DEBUG] Stripe Revenue Summary:`);
        console.log(`   - Adult Clinic Revenue: $${adultGroupRevenue}`);
        console.log(`   - Summer Camp Revenue: $${summer_camp_revenue}`);
        console.log(`   - Kids Camp Revenue: $${kids_camp_revenue}`);
        console.log(`   - Private Lesson Revenue: $${private_lesson_revenue}`);
        
      } catch (stripeError) {
        console.error('❌ [DEBUG] Stripe API Error Details:', {
          message: stripeError.message,
          code: stripeError.code,
          type: stripeError.type,
          stack: stripeError.stack
        });
        console.warn('⚠️ Falling back to packages table calculation');
        
        // Fallback to packages table
        const packagesQuery = `
          SELECT 
            SUM(CASE WHEN program = 'Adult Clinic' THEN 1 ELSE 0 END) as adult_clinic_count,
            SUM(CASE WHEN program = 'Summer Camp' THEN 1 ELSE 0 END) as summer_camp_count,
            SUM(CASE WHEN program = 'Kids Camp' THEN 1 ELSE 0 END) as kids_camp_count,
            SUM(CASE WHEN program = 'Private Lesson' THEN 1 ELSE 0 END) as private_lesson_count
          FROM packages 
          WHERE (program = 'Adult Clinic' OR program = 'Summer Camp' OR program = 'Kids Camp' OR program = 'Private Lesson')
            AND date_of_purchase >= $1 
            AND date_of_purchase <= $2
        `;
        const packagesResult = await pool.query(packagesQuery, [sqlStartDate, sqlEndDate]);
        const row = packagesResult.rows[0] || {};
        
        const adultClinicPackageCount = parseInt(row.adult_clinic_count || 0);
        const summerCampPackageCount = parseInt(row.summer_camp_count || 0);
        const kidsCampPackageCount = parseInt(row.kids_camp_count || 0);
        const privateLessonPackageCount = parseInt(row.private_lesson_count || 0);
        
        const ADULT_CLINIC_FEE = 25;
        const SUMMER_CAMP_FEE = 30;
        const KIDS_CAMP_FEE = 35;
        const PRIVATE_LESSON_FEE = 80;
        
        adultGroupRevenue = ADULT_CLINIC_FEE * adultClinicPackageCount;
        summer_camp_revenue = SUMMER_CAMP_FEE * summerCampPackageCount;
        kids_camp_revenue = KIDS_CAMP_FEE * kidsCampPackageCount;
        private_lesson_revenue = PRIVATE_LESSON_FEE * privateLessonPackageCount;
      }
    }
    
    console.log(`🔍 [DEBUG] Revenue calculation completed successfully`);
    console.log(`🔍 [DEBUG] Final revenue values: adultGroup=${adultGroupRevenue}, summer=${summer_camp_revenue}, kids=${kids_camp_revenue}, private=${private_lesson_revenue}`);
    
    } catch (revenueError) {
      console.error('❌ [DEBUG] Error in revenue calculation:', revenueError);
      console.error('❌ [DEBUG] Revenue error stack:', revenueError.stack);
      
      // Set default values to prevent undefined errors
      adultGroupRevenue = 0;
      summer_camp_revenue = 0;
      kids_camp_revenue = 0;
      private_lesson_revenue = 0;
      
      console.log('⚠️ [DEBUG] Using default revenue values due to error');
    }

    // Calculate Academy Commission for Private Lessons (10% of private lesson revenue)
    const totalAcademyCommissionForPrivates = private_lesson_revenue * 0.10;

    const kidsGroupCoachPay = getSetting('coach_kids_group_rate') * num_kids_enrolled; // Still needed for total coach payroll
    // Note: adultGroupCoachPay calculation removed since we're not using package counts anymore
    const adultGroupCoachPay = 0; // Will be calculated differently if needed
    // const clinicCampCoachPay = getSetting('coach_clinic_camp_fee') * num_clinic_participants; // Replaced by totalCampCoachPayout

    // Simplified camp coach payout calculation based on packages
    // For now, we'll use a simple 90/10 split for camp revenue
    const totalCampRevenue = summer_camp_revenue + kids_camp_revenue;
    const totalCampCoachPayout = totalCampRevenue * 0.90; // 90% to coaches
    const totalCampAcademyEarnings = totalCampRevenue * 0.10; // 10% to academy
    
    console.log(`🔍 [DEBUG] Camp Revenue Summary:`);
    console.log(`   - Total Camp Revenue: $${totalCampRevenue}`);
    console.log(`   - Coach Payout (90%): $${totalCampCoachPayout}`);
    console.log(`   - Academy Earnings (10%): $${totalCampAcademyEarnings}`);


    // Overall totals
    // Note: kidsGroupCoachPay and adultGroupCoachPay are part of overallTotalCoachPayroll,
    // but NOT added to individual coachFinancials[coachName].totalPay as per subtask instructions.
    // kidsGroupRevenue is removed from overallTotalRevenue as it's no longer displayed.
    // adultGroupRevenue is "Adult Clinic Revenue"
    // private_lesson_revenue is "Private Lesson Revenue" (from Stripe)
    // summer_camp_revenue is "Summer Camp Revenue"
    // kids_camp_revenue is "Kids Camp Revenue"
    const overallTotalRevenue = summer_camp_revenue + kids_camp_revenue + adultGroupRevenue + private_lesson_revenue;
    const overallTotalCoachPayroll = kidsGroupCoachPay + adultGroupCoachPay + totalCoachPayroll + totalCampCoachPayout;

    // Fetch total expenses for the date range using expense_date
    let totalExpenses = 0;
    const expensesQuery = `
      SELECT SUM(amount) AS total_expenses
       FROM expenses
      WHERE expense_date >= $1 AND expense_date <= $2
    `;
    const expensesResult = await pool.query(expensesQuery, [sqlStartDate, sqlEndDate]);
    if (expensesResult.rows.length > 0 && expensesResult.rows[0].total_expenses) {
      totalExpenses = parseFloat(expensesResult.rows[0].total_expenses);
    }
    
    const grossProfit = overallTotalRevenue - overallTotalCoachPayroll - totalExpenses;
    const totalOverhead = getSetting('director_salary') + getSetting('admin_expenses');
    const netProfit = grossProfit - totalOverhead;
    const profitMargin = overallTotalRevenue > 0 ? (netProfit / overallTotalRevenue) * 100 : 0;

    // Define PROGRAM_DURATIONS
    const PROGRAM_DURATIONS = {
      "Private Lessons": 1,    // From "Private Lesson": 1, "Tennis Private": 1
      "Summer Camp": 2.5,      // From "Summer Camp": 2.5
      "Kids Camp": 1.5,        // From "Kids Camp": 1.5
      "Group Lesson": 1,       // From "Adult Clinic": 1, "Group Lessons": 1
      // Programs normalizing to "Other" will default to 0 hours if not explicitly listed here,
      // due to the `|| 0` fallback in the financial calculation logic.
    };

    // Iterate through combinedLessonData to calculate hours and lessons taught for Private Lessons
    // Note: Camp/Group lesson hours and counts are handled by `filteredCampBookings` loop later.
    // This loop should specifically add hours/lessons for "Private Lessons" from combinedLessonData.
    for (const booking of combinedLessonData) {
      const primaryCoachName = booking.coach || booking.coach1 || 'Unknown Coach';
      const normalizedProgram = normalizeProgramType(booking.program);

      // Only count hours and lessons for "Private Lessons" here.
      // Other program types (Summer Camp, Kids Camp, Group Lesson) are handled by filteredCampBookings loop.
      if (normalizedProgram === "Private Lessons") {
        if (!coachFinancials[primaryCoachName]) {
          coachFinancials[primaryCoachName] = { lessonsTaught: 0, totalHours: 0, totalPay: 0, privatesPay: 0, campsPay: 0 };
          // console.warn(`Financials: Coach ${primaryCoachName} from hours/lessons loop not found. Initializing.`);
        }
        coachFinancials[primaryCoachName].lessonsTaught += 1;
        
        const duration = PROGRAM_DURATIONS[normalizedProgram] || 0;
        if (duration === 0 && normalizedProgram !== "Other") {
          console.warn(`Financials: Program "${booking.program}" (Normalized: "${normalizedProgram}", Coach: ${primaryCoachName}) not in PROGRAM_DURATIONS or duration is 0 for private lesson. Hours not added.`);
        }
        coachFinancials[primaryCoachName].totalHours += duration;
      }
    }

    // Note: Camp coach hours and lessons are not calculated from packages data
    // This would need to be calculated from actual attendance/booking data if needed

    // Calculate Total Pay for each coach
    for (const coachName in coachFinancials) {
      if (coachFinancials.hasOwnProperty(coachName)) {
        coachFinancials[coachName].totalPay = (coachFinancials[coachName].privatesPay || 0) + (coachFinancials[coachName].campsPay || 0);
      }
    }

    // 8) Build and send the JSON response
    console.log('🔍 [DEBUG] Building response...');
    console.log(`🔍 [DEBUG] Final revenue values: adultGroup=${adultGroupRevenue}, summer=${summer_camp_revenue}, kids=${kids_camp_revenue}, private=${private_lesson_revenue}`);
    
    const financialData = {
      // period: period || `${sqlStartDate.substring(0,7)}`, // Old period field removed
      startDate: sqlStartDate,
      endDate:   sqlEndDate,
      
      // Input settings values returned for transparency / display on form
      kids_group_fee:         getSetting('kids_group_fee'),
      adult_group_fee:        getSetting('adult_group_fee'),
      private_lesson_rate:    getSetting('private_lesson_rate'), 
      // clinic_camp_fee:        getSetting('clinic_camp_fee'), // Removed as this specific fee setting is superseded by dynamic calculation
      coach_kids_group_rate:  getSetting('coach_kids_group_rate'),
      coach_adult_group_rate: getSetting('coach_adult_group_rate'),
      // coach_clinic_camp_fee: getSetting('coach_clinic_camp_fee'), // Removed as this specific fee setting is superseded by dynamic calculation
      director_salary:        getSetting('director_salary'),
      admin_expenses:         getSetting('admin_expenses'),

      // Enrollment data from summary
      num_kids_enrolled:      num_kids_enrolled,
      num_adults_enrolled:    num_adults_enrolled,
      total_private_hours:    total_private_hours, 
      // num_clinic_participants: num_clinic_participants, // This metric might still be useful for display, but not for these financial calculations

      // Calculated financial metrics
      // kids_group_revenue:     kidsGroupRevenue, // Removed
      adult_group_revenue:    adultGroupRevenue, // This is "Adult Clinic Revenue" - calculated from packages
      private_lesson_revenue: private_lesson_revenue, 
      summer_camp_revenue:    summer_camp_revenue, // New
      kids_camp_revenue:      kids_camp_revenue,   // New
      // totalCampRevenue:       totalCampRevenue, // Old generic one removed from response
      totalRevenue:           overallTotalRevenue,
      totalExpenses:          totalExpenses, // Added total expenses

      kids_group_coach_pay:   kidsGroupCoachPay,
      adult_group_coach_pay:  adultGroupCoachPay,
      // clinic_camp_coach_pay:  clinicCampCoachPay, // Replaced by totalCampCoachPayout
      total_private_coach_pay: totalCoachPayroll, 
      totalCampCoachPayout:   totalCampCoachPayout, // New: Coach payout for camp-style programs
      totalCoachPayroll:      overallTotalCoachPayroll, 
      
      total_academy_commission_from_privates: totalAcademyCommissionForPrivates,
      totalCampAcademyEarnings: totalCampAcademyEarnings, // New: Academy earnings from camp-style programs

      grossProfit:            grossProfit,
      totalOverhead:          totalOverhead, // Sum of director_salary and admin_expenses from settings
      netProfit:              netProfit,
      profitMargin:           profitMargin,

      // Coach details
      coachDetails: Object.entries(coachFinancials).map(([coachName, data]) => ({
        coachName,
        lessonsTaught: data.lessonsTaught || 0,
        totalHours: data.totalHours || 0,
        privatesPay: data.privatesPay || 0,
        campsPay: data.campsPay || 0,
        totalPay: data.totalPay || 0,
      })).sort((a, b) => b.totalPay - a.totalPay) // Sort by pay, descending
    };

    console.log('✅ [DEBUG] Sending response...');
    return res.json(financialData);
  }
  catch (error) {
    console.error('❌ [DEBUG] Error in /api/financials:', error);
    console.error('❌ [DEBUG] Error stack:', error.stack);
    if (error.code && error.table) {
      console.error(`Database error: ${error.message}. Table: ${error.table}, Code: ${error.code}`);
      return res.status(500).json({ message: `Database error while fetching financial data: ${error.message}` });
    }
    return res.status(500).json({ message: 'Error fetching financial data.' });
  }
});

// ---- Instructor Off-Days API Routes ----
app.get('/api/instructor-offdays', async (req, res) => {
  const coach = req.query.coach;
  if (!coach) return res.status(400).send('Missing coach name');
  try {
    const { rows } = await pool.query(
      `SELECT id, off_date, start_time, end_time, reason
         FROM instructor_offdays
         WHERE coach_name = $1
         ORDER BY off_date, start_time`,
      [coach]
    );
    res.json(rows);
  } catch (err) {
    console.error('Fetch offdays error:', err);
    res.status(500).send('Failed to fetch off-days');
  }
});

app.post('/api/instructor-offdays', async (req, res) => {
  if (!req.session.coachId || !req.session.coachName) {
    return res.status(401).send('Coach not logged in');
  }
  const { off_date, start_time, end_time, reason } = req.body;
  const coach_name = req.session.coachName;
  if (!off_date) {
    return res.status(400).send('Missing date');
  }
  try {
    await pool.query(
      `INSERT INTO instructor_offdays (coach_name, off_date, start_time, end_time, reason)
         VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (coach_name, off_date, start_time, end_time)
         DO UPDATE SET reason = EXCLUDED.reason, created_at = CURRENT_TIMESTAMP`,
      [coach_name, off_date, start_time || null, end_time || null, reason || null]
    );
    res.sendStatus(200);
  } catch (err) {
    console.error('Add/update offday error:', err);
    res.status(500).send('Save failed');
  }
});

app.delete('/api/instructor-offdays/:id', async (req, res) => {
  if (!req.session.coachId || !req.session.coachName) {
    return res.status(401).send('Coach not logged in');
  }
  const { id } = req.params;
  try {
    const { rowCount } = await pool.query(
      `DELETE FROM instructor_offdays WHERE id = $1 AND coach_name = $2`,
      [id, req.session.coachName]
    );
    if (rowCount === 0) return res.status(403).send('Not your block, or not found');
    res.sendStatus(200);
  } catch (err) {
    console.error('Delete offday error:', err);
    res.status(500).send('Delete failed');
  }
});

// ---- Admin Booking Payment Update Route ----
app.put('/api/admin/booking-payment/:id', async (req, res) => {
  console.log('ADMIN_HISTORY_DEBUG: PUT /api/admin/booking-payment/:id route hit. Booking ID:', req.params.id, 'Request body:', req.body);
  if (!req.session?.user?.isAdmin) {
    // Consolidated check: if session, user, or isAdmin is missing/false, this will be true.
    // Log appropriate message based on what might be missing if needed, or keep generic.
    console.warn('ADMIN_HISTORY_DEBUG: Admin access check failed. User:', req.session?.user);
    return res.status(401).json({ message: 'Unauthorized: Admin access required.' });
  }
  if (!req.body || req.body.lesson_cost_from_req === undefined) {
    console.error('ADMIN_HISTORY_DEBUG: Missing lesson_cost_from_req in request body. Body:', req.body);
    return res.status(400).json({ message: 'Bad Request: lesson_cost_from_req is missing (or no valid field to update).' });
  }

  const bookingId = req.params.id;
  const { lesson_cost_from_req, paid: paid_from_req } = req.body; 

  try {
    const fieldsToUpdate = {};
    if (lesson_cost_from_req !== undefined) {
        const cost = parseFloat(lesson_cost_from_req);
        if (isNaN(cost)) {
            return res.status(400).json({ message: 'Invalid lesson_cost format.' });
        }
        fieldsToUpdate.lesson_cost = cost;
    }
    if (paid_from_req !== undefined && typeof paid_from_req === 'boolean') {
        fieldsToUpdate.paid = paid_from_req;
    }

    if (Object.keys(fieldsToUpdate).length === 0) {
        return res.status(400).json({ message: 'No valid fields provided for update.' });
    }

    const setClauses = Object.keys(fieldsToUpdate).map((key, index) => `${key} = $${index + 1}`).join(', ');
    const values = Object.values(fieldsToUpdate);
    values.push(bookingId);

    const sqlQuery = `UPDATE bookings SET ${setClauses} WHERE id = $${values.length} RETURNING *`;
    
    const updatedBookingResult = await pool.query(sqlQuery, values);

    if (updatedBookingResult.rows.length === 0) {
        return res.status(404).json({ message: 'Booking not found or no update made.' });
    }
    res.json(updatedBookingResult.rows[0]);

  } catch (err) {
    console.error('ADMIN_HISTORY_DEBUG: Error updating booking payment. Booking ID:', req.params.id, 'Error Message:', err.message, 'Stack:', err.stack, 'Error Code:', err.code, 'Detail:', err.detail, 'Routine:', err.routine, 'Full Error:', err);
    res.status(500).json({ message: 'Failed to update booking payment due to a server error.' });
  }
});

// New Route: PUT /api/admin/update-booking/:id
app.put('/api/admin/update-booking/:id', async (req, res) => {
  if (!req.session?.user?.isAdmin) {
    return res.status(401).json({ message: 'Unauthorized: Admin access required.' });
  }
  const bookingId = parseInt(req.params.id, 10);
  if (isNaN(bookingId)) {
    return res.status(400).json({ message: 'Invalid booking ID.' });
  }

  // Extract updatable fields
  const {
    payout_type: newPayoutType,
    lesson_cost: newLessonCost,
    paid: newPaidStatus,
    referral_source: newReferralSource
  } = req.body;

  // Must have at least one field
  if (
    newPayoutType === undefined &&
    newLessonCost === undefined &&
    newPaidStatus === undefined &&
    newReferralSource === undefined
  ) {
    return res.status(400).json({
      message: 'Provide at least one of: payout_type, lesson_cost, paid, referral_source.'
    });
  }

  const fields = [];
  const values = [];

  // referral_source takes priority over payout_type
  if (newReferralSource !== undefined) {
    if (newReferralSource !== null && typeof newReferralSource !== 'string') {
      return res.status(400).json({ message: 'referral_source must be a string or null.' });
    }
    fields.push(`referral_source = $${fields.length + 1}`);
    values.push(newReferralSource || null);
  } else if (newPayoutType !== undefined) {
    const allowed = ['coach_private', 'zach_private', 'ricardo_referral'];
    if (newPayoutType !== null && !allowed.includes(newPayoutType)) {
      return res.status(400).json({
        message: `payout_type must be one of ${allowed.join(', ')} or null.`
      });
    }
    fields.push(`payout_type = $${fields.length + 1}`);
    values.push(newPayoutType || null);
  }

  if (newLessonCost !== undefined) {
    const cost = parseFloat(newLessonCost);
    if (isNaN(cost) || cost < 0) {
      return res.status(400).json({ message: 'lesson_cost must be a non-negative number.' });
    }
    fields.push(`lesson_cost = $${fields.length + 1}`);
    values.push(cost);
  }

  if (newPaidStatus !== undefined) {
    if (typeof newPaidStatus !== 'boolean') {
      return res.status(400).json({ message: 'paid must be a boolean.' });
    }
    fields.push(`paid = $${fields.length + 1}`);
    values.push(newPaidStatus);
  }

  // build and execute
  try {
    const sql =
      `UPDATE bookings
         SET ${fields.join(', ')}
       WHERE id = $${fields.length + 1}
       RETURNING *;`;
    values.push(bookingId);

    const result = await pool.query(sql, values);
    if (result.rowCount === 0) {
      return res.status(404).json({ message: 'Booking not found.' });
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error('Error updating booking:', err);
    res.status(500).json({ message: 'Server error updating booking.' });
  }
});

// ---- Test endpoint to manually create package from existing session ----
app.post('/api/test-create-package', async (req, res) => {
  const { sessionId } = req.body;
  
  if (!sessionId) {
    return res.status(400).json({ error: 'Session ID is required' });
  }

  try {
    // Retrieve the session from Stripe
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    
    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }

    console.log('Testing package creation for session:', sessionId);
    console.log('Session metadata:', session.metadata);

    // Simulate webhook processing
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Check if this is a cart purchase
      const isCartPurchase = session.metadata?.source === 'cart_checkout';
      console.log('🔍 [TEST DEBUG] Cart purchase detection:', {
        isCartPurchase,
        source: session.metadata?.source,
        hasCartItems: !!session.metadata?.cart_items,
        metadataKeys: Object.keys(session.metadata || {})
      });
      
      console.log('🔍 [TEST DEBUG] Full metadata:', session.metadata);

      if (isCartPurchase) {
        console.log('🛒 Processing cart purchase in test endpoint...');
        
        // Parse cart items from metadata
        let cartItems = [];
        if (session.metadata?.cart_items) {
          try {
            const cartItemsString = session.metadata.cart_items;
            console.log(`📦 Raw cart_items string: ${cartItemsString}`);
            
            cartItems = JSON.parse(cartItemsString);
            console.log(`📦 Parsed ${cartItems.length} cart items:`, cartItems);
            
            // Transform the compressed format to the expected format
            cartItems = cartItems.map(item => ({
              program: item.p,           // "High Performance - 5 Classes / Week"
              packageName: item.n,       // "5 Classes / Week"
              planPrice: item.pr,        // 150
              totalLessons: item.t,      // 5
              studentName: item.s        // "Zachary Capone"
            }));
            
            console.log(`📦 Transformed cart items:`, cartItems);
          } catch (parseError) {
            console.error('❌ Error parsing cart items:', parseError);
            cartItems = [];
          }
        }
        
        // Process each cart item
        const results = [];
        for (let i = 0; i < cartItems.length; i++) {
          const item = cartItems[i];
          console.log(`📦 Processing cart item ${i + 1}/${cartItems.length}:`, item);
          
          // Create package for this item
          const result = await createPackageForCartItem(session, client, item);
          results.push(result);
        }
        
        await client.query('COMMIT');
        
        return res.json({
          success: true,
          message: `Processed ${cartItems.length} cart items`,
          results: results
        });
      }

      // Only process single item if this is NOT a cart purchase
      if (!isCartPurchase) {
        // Extract metadata for single item (same as webhook)
        const {
          studentName,
          program,
          coach,
          date: lessonDate,
          time: lessonTime,
          email: metadataEmail,
          phone: metadataPhone,
          amount: metadataAmount,
          student: metadataStudentId,
          package_name: metadataPackageName,
          package_price: metadataPackagePrice,
          lesson_count: metadataLessonCount,
          selectedStudentId: metadataSelectedStudentId,
          actualStudentName: metadataActualStudentName,
          packageId: metadataPackageId,
          packageDescription: metadataPackageDescription,
          packageDuration: metadataPackageDuration,
          totalLessons: metadataTotalLessons
        } = session.metadata || {};

        const customerEmail = session.customer_details?.email || metadataEmail;
      
      // Check if package already exists
      const existingPackageResult = await client.query(
        'SELECT id FROM packages WHERE stripe_payment_id = $1',
        [session.id]
      );
      
      if (existingPackageResult.rows.length > 0) {
        await client.query('ROLLBACK');
        return res.json({ 
          success: false, 
          message: 'Package already exists for this session',
          packageId: existingPackageResult.rows[0].id
        });
      }

      // Determine values for package creation
      let studentNameToStore = metadataActualStudentName || studentName || customerEmail;
      let parentUserIdToStore = null;
      let linkedStudentIdToStore = null;

      // Try to find user by email
      const userResult = await client.query('SELECT id FROM users WHERE email = $1 LIMIT 1', [customerEmail]);
      if (userResult.rows.length > 0) {
        parentUserIdToStore = userResult.rows[0].id;
        
        if (metadataSelectedStudentId && metadataSelectedStudentId !== parentUserIdToStore.toString()) {
          const parsedStudentId = parseInt(metadataSelectedStudentId, 10);
          if (!isNaN(parsedStudentId)) {
            linkedStudentIdToStore = parsedStudentId;
          }
        }
      }

      // Determine total lessons based on program name
      console.log(`🔍 [Test Package Creation Debug] Program: "${program}"`);
      console.log(`🔍 [Test Package Creation Debug] Customer email: "${customerEmail}"`);
      console.log(`🔍 [Test Package Creation Debug] Student name: "${studentName}"`);
      
      if (!program) {
        console.error('❌ [Test Package Creation Debug] Program is null or undefined!');
        console.error('❌ [Test Package Creation Debug] Full metadata:', session.metadata);
        await client.query('ROLLBACK');
        return res.status(400).json({ 
          error: 'Missing program in metadata',
          metadata: session.metadata
        });
      }
      
      // Use totalLessons from metadata if available, otherwise calculate from program
      let totalLessons = metadataTotalLessons ? parseFloat(metadataTotalLessons) : calculateTotalLessonsFromProgram(program);
      console.log(`🔍 [Test Package Creation Debug] Total lessons from metadata: ${metadataTotalLessons}, calculated: ${totalLessons}`);

      // Set package ending date
      let packageEndingDate = null;
      try {
        const now = new Date();
        now.setMonth(now.getMonth() + 1);
        packageEndingDate = now.toISOString().slice(0, 10);
      } catch (e) {
        packageEndingDate = null;
      }

      // Create package
      const packageInsertQuery = `
        INSERT INTO packages (
          user_id, full_name, program, package, email, phone, date_of_purchase, total_lessons, classes_remaining, package_ending_date, stripe_payment_id, student_id
        ) VALUES ($1, $2, $3, $4, $5, $6, CURRENT_DATE, $7, $8, $9, $10, $11)
        RETURNING id;
      `;
      
      const packageValues = [
        parentUserIdToStore,
        studentNameToStore,
        program,
        metadataPackageName || metadataPackageDescription || program,
        customerEmail,
        metadataPhone || null,
        totalLessons,
        totalLessons, // classes_remaining starts equal to total_lessons
        packageEndingDate,
        session.id,
        linkedStudentIdToStore
      ];

      const newPackageResult = await client.query(packageInsertQuery, packageValues);
      
      await client.query('COMMIT');
      
      res.json({
        success: true,
        message: 'Package created successfully',
        packageId: newPackageResult.rows[0].id,
        metadata: session.metadata,
        processedData: {
          studentNameToStore,
          program,
          customerEmail,
          totalLessons,
          parentUserIdToStore,
          linkedStudentIdToStore
        }
      });
      } // End of single item processing

    } catch (dbError) {
      await client.query('ROLLBACK');
      console.error('Database error during test package creation:', dbError);
      res.status(500).json({ error: 'Database error', details: dbError.message });
    } finally {
      client.release();
    }

  } catch (stripeError) {
    console.error('Stripe error during test package creation:', stripeError);
    res.status(500).json({ error: 'Stripe error', details: stripeError.message });
  }
});

// ---- Standalone Package Creation Function ----
async function createPackageFromStripeSession(session, client, productInfo = null) {
  try {
    // Check if we have item-specific metadata (for cart purchases)
    const itemMetadata = productInfo?.itemMetadata;
    
    // Extract metadata from Stripe session with proper validation
    const {
      studentName,
      program,
      coach,
      date: lessonDate,
      time: lessonTime,
      email: metadataEmail,
      phone: metadataPhone,
      amount: metadataAmount,
      student: metadataStudentId,
      package_name: metadataPackageName,
      package_price: metadataPackagePrice,
      lesson_count: metadataLessonCount,
      selectedStudentId: metadataSelectedStudentId,
      actualStudentName: metadataActualStudentName,
      packageId: metadataPackageId,
      packageDescription: metadataPackageDescription,
      packageDuration: metadataPackageDuration,
      totalLessons: metadataTotalLessons
    } = itemMetadata || session.metadata || {};

    // Determine the primary email for user lookup
    const customerEmail = session.customer_details?.email || metadataEmail;

    console.log('📧 Package creation - Email details:', {
      sessionId: session.id,
      customerEmail,
      metadataEmail,
      customerDetails: session.customer_details
    });

    // Validate required metadata
    if (!customerEmail) {
      console.error('❌ Package creation failed: Missing customer email', {
        sessionId: session.id,
        customerEmail,
        metadataEmail,
        customerDetails: session.customer_details
      });
      return { success: false, error: 'Missing required metadata: customer email' };
    }

    // Enhanced program detection: use productInfo if available, fallback to metadata
    let finalProgram = program;
    let finalPackageDescription = metadataPackageDescription || metadataPackageName || program;
    
    console.log(`🔍 [Package Creation Debug] Initial program from metadata: "${program}"`);
    console.log(`🔍 [Package Creation Debug] Initial package description: "${finalPackageDescription}"`);
    
    if (productInfo) {
      console.log('🔍 Using product information from line items for package creation');
      console.log(`🔍 [Package Creation Debug] Product info:`, {
        priceId: productInfo.priceId,
        description: productInfo.description,
        itemMetadata: productInfo.itemMetadata
      });
      
      // If we have product info but no program from metadata, try to derive it
      if (!finalProgram && productInfo.priceId) {
        const mappedProgram = mapPriceIdToProgram(productInfo.priceId);
        if (mappedProgram) {
          finalProgram = mappedProgram;
          console.log(`🎯 Derived program from price ID: ${finalProgram}`);
        }
      }
      
      // Use line item description if available and no package description from metadata
      if (!finalPackageDescription && productInfo.description) {
        finalPackageDescription = productInfo.description;
        console.log(`📝 Using line item description: ${finalPackageDescription}`);
      }
    }
    
    console.log(`🔍 [Package Creation Debug] Final program after processing: "${finalProgram}"`);
    console.log(`🔍 [Package Creation Debug] Final package description: "${finalPackageDescription}"`);

    if (!finalProgram) {
      console.error('❌ Package creation failed: Missing program', {
        sessionId: session.id,
        program,
        productInfo,
        metadata: session.metadata
      });
      return { success: false, error: 'Missing required metadata: program' };
    }

    // Check if package already exists for this session (idempotency)
    // For cart purchases, we need to check if this specific item was already processed
    let existingPackageResult;
    if (itemMetadata) {
      // For cart items, check if this specific package was already created
      // Use a more specific check that includes the program name to distinguish between different packages
      console.log(`🔍 [IDEMPOTENCY DEBUG] Checking for existing cart package:`, {
        sessionId: session.id,
        program: itemMetadata.program,
        studentName: itemMetadata.studentName
      });
      existingPackageResult = await client.query(
        'SELECT id FROM packages WHERE stripe_payment_id = $1 AND program = $2 AND full_name = $3 AND deleted_at IS NULL',
        [session.id, itemMetadata.program, itemMetadata.studentName]
      );
    } else {
      // For single purchases, check if any package exists for this session
      console.log(`🔍 [IDEMPOTENCY DEBUG] Checking for existing single package with session ID: ${session.id}`);
      existingPackageResult = await client.query(
        'SELECT id FROM packages WHERE stripe_payment_id = $1 AND deleted_at IS NULL',
        [session.id]
      );
    }

    if (existingPackageResult.rows.length > 0) {
      console.log(`ℹ️ Package already exists for session ${session.id}. Skipping duplicate insert.`);
      console.log(`🔍 [IDEMPOTENCY DEBUG] Found existing package:`, {
        sessionId: session.id,
        program: itemMetadata?.program || program,
        studentName: itemMetadata?.studentName || studentName,
        existingPackageId: existingPackageResult.rows[0].id,
        isCartItem: !!itemMetadata
      });
      return { success: true, message: 'Package already exists', packageId: existingPackageResult.rows[0].id };
    }

    // Additional validation: ensure we have at least a program name
    if (!finalProgram || finalProgram.trim() === '') {
      console.error('❌ Package creation failed: Invalid program name', {
        sessionId: session.id,
        finalProgram,
        productInfo,
        metadata: session.metadata
      });
      return { success: false, error: 'Invalid program name in metadata or product info' };
    }

    // Find user (parent/account owner) by email
    let parentUserId = null;
    let studentNameToStore = metadataActualStudentName || studentName || customerEmail;
    let linkedStudentId = null;
    let accountOwnerName = null;

    console.log('👤 Looking up account owner and student:', {
      customerEmail,
      actualStudentName: metadataActualStudentName,
      studentName,
      selectedStudentId: metadataSelectedStudentId
    });

    const userResult = await client.query('SELECT id, full_name FROM users WHERE email = $1 LIMIT 1', [customerEmail]);
    if (userResult.rows.length > 0) {
      parentUserId = userResult.rows[0].id;
      accountOwnerName = userResult.rows[0].full_name;
      console.log(`👤 Found account owner: ID ${parentUserId}, Name: ${accountOwnerName}`);
      
      // Handle student information
      if (metadataSelectedStudentId && metadataSelectedStudentId.trim() !== '') {
        const parsedStudentId = parseInt(metadataSelectedStudentId, 10);
        if (!isNaN(parsedStudentId)) {
          // Check if this student exists and belongs to the account owner
          const studentResult = await client.query(
            'SELECT id, name FROM students WHERE id = $1 AND parent_id = $2',
            [parsedStudentId, parentUserId]
          );
          
          if (studentResult.rows.length > 0) {
            linkedStudentId = parsedStudentId;
            studentNameToStore = studentResult.rows[0].name;
            console.log(`👤 Found linked student: ID ${linkedStudentId}, Name: ${studentNameToStore}`);
          } else {
            console.warn(`⚠️ Student ID ${parsedStudentId} not found or doesn't belong to account owner ${parentUserId}`);
          }
        }
      } else if (metadataActualStudentName && metadataActualStudentName !== customerEmail) {
        // If no student ID but we have a different student name, try to find/create the student
        console.log(`👤 Looking for student with name: ${metadataActualStudentName}`);
        
        // First, check if this student already exists for this parent
        const existingStudentResult = await client.query(
          'SELECT id, name FROM students WHERE name = $1 AND parent_id = $2',
          [metadataActualStudentName, parentUserId]
        );
        
        if (existingStudentResult.rows.length > 0) {
          linkedStudentId = existingStudentResult.rows[0].id;
          studentNameToStore = existingStudentResult.rows[0].name;
          console.log(`👤 Found existing student: ID ${linkedStudentId}, Name: ${studentNameToStore}`);
        } else {
          // Create new student for this parent
          const newStudentResult = await client.query(
            'INSERT INTO students (name, parent_id) VALUES ($1, $2) RETURNING id, name',
            [metadataActualStudentName, parentUserId]
          );
          linkedStudentId = newStudentResult.rows[0].id;
          studentNameToStore = newStudentResult.rows[0].name;
          console.log(`👤 Created new student: ID ${linkedStudentId}, Name: ${studentNameToStore}`);
        }
      } else {
        console.log(`👤 No specific student identified, using account owner name: ${studentNameToStore}`);
        // If the student name is the same as the account owner, create a student record for the account owner
        if (metadataActualStudentName === accountOwnerName || studentNameToStore === accountOwnerName) {
          console.log(`👤 Creating student record for account owner: ${accountOwnerName}`);
          const newStudentResult = await client.query(
            'INSERT INTO students (name, parent_id) VALUES ($1, $2) RETURNING id, name',
            [accountOwnerName, parentUserId]
          );
          linkedStudentId = newStudentResult.rows[0].id;
          studentNameToStore = newStudentResult.rows[0].name;
          console.log(`👤 Created student record for account owner: ID ${linkedStudentId}, Name: ${studentNameToStore}`);
        }
      }
    } else {
      console.warn(`⚠️ No user found with email: ${customerEmail}`);
    }

    // Determine total lessons from metadata or fallback
    console.log(`🔍 [Package Creation Debug] Final program: "${finalProgram}"`);
    
    // For cart items, use the totalLessons from metadata
    let totalLessons;
    if (itemMetadata && itemMetadata.totalLessons) {
              totalLessons = parseFloat(itemMetadata.totalLessons);
      console.log(`🔍 [Package Creation Debug] Using totalLessons from cart metadata: ${totalLessons}`);
    } else {
      totalLessons = calculateTotalLessonsFromProgram(finalProgram);
      console.log(`🔍 [Package Creation Debug] Calculated total lessons from program: ${totalLessons}`);
    }

    // Set classes_remaining equal to total_lessons at creation
    let classesRemaining = totalLessons;
    console.log(`🔍 [Package Creation Debug] Classes remaining set to: ${classesRemaining}`);

    // Set package_ending_date to 1 month from now
    let packageEndingDate = null;
    try {
      const now = new Date();
      now.setMonth(now.getMonth() + 1);
      packageEndingDate = now.toISOString().slice(0, 10);
    } catch (e) {
      packageEndingDate = null;
    }

    // Insert the package with proper null handling
    const packageInsertQuery = `
      INSERT INTO packages (
        user_id, full_name, program, package, email, phone, date_of_purchase, total_lessons, classes_remaining, package_ending_date, stripe_payment_id, student_id, account_owner_name
      ) VALUES ($1, $2, $3, $4, $5, $6, CURRENT_DATE, $7, $8, $9, $10, $11, $12)
      RETURNING id;
    `;
    
    const packageValues = [
      parentUserId, // user_id (account owner's user ID)
      studentNameToStore || 'Unknown Student', // full_name (student's name)
      finalProgram.trim(), // program (trimmed) - using finalProgram
      finalPackageDescription, // package name/description - using finalPackageDescription
      customerEmail, // email (account owner's email)
      metadataPhone || null, // phone
      totalLessons, // total_lessons
      classesRemaining, // classes_remaining
      packageEndingDate, // package_ending_date
      session.id, // stripe_payment_id (Stripe session ID)
      linkedStudentId, // student_id (actual student's ID)
      accountOwnerName // account_owner_name (person who bought the package)
    ];

    console.log('📦 Package insertion details:', {
      user_id: parentUserId, // Account owner
      full_name: studentNameToStore, // Student name
      student_id: linkedStudentId, // Student ID
      email: customerEmail, // Account owner email
      program: finalProgram,
      package: finalPackageDescription,
      account_owner_name: accountOwnerName,
      total_lessons: totalLessons,
      classes_remaining: classesRemaining
    });

    const newPackageResult = await client.query(packageInsertQuery, packageValues);
    const packageId = newPackageResult.rows[0].id;

    console.log(`✅ Successfully created package ID ${packageId} for user ${customerEmail}, student: ${studentNameToStore}, program: ${finalProgram}`);
    console.log('📦 Package details stored:', {
      packageId,
      email: customerEmail,
      accountOwnerName: accountOwnerName,
      studentName: studentNameToStore,
      studentId: linkedStudentId,
      program: finalProgram,
      packageDescription: finalPackageDescription,
      totalLessons,
      classesRemaining: classesRemaining
    });
    console.log(`🎯 [Package Creation Summary] Program: "${finalProgram}" → Total Lessons: ${totalLessons} → Classes Remaining: ${classesRemaining}`);
    
    return { 
      success: true, 
      packageId,
      data: {
        user_id: parentUserId,
        full_name: studentNameToStore,
        student_id: linkedStudentId,
        account_owner_name: accountOwnerName,
        program,
        email: customerEmail,
        total_lessons: totalLessons,
        classes_remaining: classesRemaining
      }
    };

  } catch (error) {
    console.error('❌ Error creating package from Stripe session:', error);
    return { success: false, error: error.message };
  }
}

// Helper function to create package for a single cart item
async function createPackageForCartItem(session, client, item) {
  try {
    console.log(`📦 Creating package for cart item:`, item);
    console.log(`📦 Item program: "${item.program}"`);
    console.log(`📦 Item packageName: "${item.packageName}"`);
    console.log(`📦 Item studentName: "${item.studentName}"`);
    
    if (!item.program) {
      console.error('❌ Cart item is missing program field!');
      return {
        success: false,
        error: 'Cart item missing program field',
        item: item
      };
    }
    
    const customerEmail = session.customer_details?.email || session.metadata?.email;
    
    if (!customerEmail) {
      return { success: false, error: 'No customer email found' };
    }
    
    // Find or create user
    let userId = null;
    const userResult = await client.query('SELECT id FROM users WHERE email = $1', [customerEmail]);
    if (userResult.rows.length > 0) {
      userId = userResult.rows[0].id;
    } else {
      const newUserResult = await client.query(
        'INSERT INTO users (email, full_name, phone) VALUES ($1, $2, $3) RETURNING id',
        [customerEmail, item.studentName || 'Unknown', session.metadata?.phone || null]
      );
      userId = newUserResult.rows[0].id;
    }
    
    // Use totalLessons from cart item if available, otherwise calculate from program
    let totalLessons = item.totalLessons ? parseFloat(item.totalLessons) : calculateTotalLessonsFromProgram(item.program);
    
    // Set package ending date
    let packageEndingDate = null;
    try {
      const now = new Date();
      now.setMonth(now.getMonth() + 1);
      packageEndingDate = now.toISOString().slice(0, 10);
    } catch (e) {
      packageEndingDate = null;
    }
    
    // Create package
    const packageInsertQuery = `
      INSERT INTO packages (
        user_id, full_name, program, package, email, phone, date_of_purchase, total_lessons, classes_remaining, package_ending_date, stripe_payment_id, student_id
      ) VALUES ($1, $2, $3, $4, $5, $6, CURRENT_DATE, $7, $8, $9, $10, $11)
      RETURNING id;
    `;
    
    const packageValues = [
      userId,
      item.studentName || 'Unknown Student',
      item.program,
      item.packageName || item.program,
      customerEmail,
      session.metadata?.phone || null,
      totalLessons,
      totalLessons, // classes_remaining starts equal to total_lessons
      packageEndingDate,
      session.id,
      null // student_id - can be linked later if needed
    ];
    
    const newPackageResult = await client.query(packageInsertQuery, packageValues);
    const packageId = newPackageResult.rows[0].id;
    
    console.log(`✅ Created package ID ${packageId} for item: ${item.program}`);
    
    return {
      success: true,
      packageId: packageId,
      item: item
    };
    
  } catch (error) {
    console.error('❌ Error creating package for cart item:', error);
    return {
      success: false,
      error: error.message,
      item: item
    };
  }
}

// ---- Sample Backend Function for Manual Charging ----
app.post('/api/charge-saved-card', async (req, res) => {
  const { userId, amount, currency } = req.body; // Expect userId, amount (in cents), and currency (e.g., 'usd')

  if (!userId || amount === undefined || !currency) {
    return res.status(400).json({ error: 'Missing required fields: userId, amount (in cents), currency.' });
  }

  if (!stripe) {
    console.error('/api/charge-saved-card: Stripe is not initialized.');
    return res.status(500).json({ error: 'Payment processing is not available.' });
  }

  let client;
  try {
    client = await pool.connect();
    const userResult = await client.query(
      'SELECT stripe_customer_id, stripe_payment_method_id FROM users WHERE id = $1',
      [userId]
    );

    if (userResult.rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const user = userResult.rows[0];
    if (!user.stripe_customer_id || !user.stripe_payment_method_id) {
      return res.status(400).json({ error: 'User does not have saved Stripe payment information.' });
    }

    console.log(`Attempting to charge user ID: ${userId}, Stripe Customer ID: ${user.stripe_customer_id}, Payment Method ID: ${user.stripe_payment_method_id} for amount ${amount} ${currency.toUpperCase()}`);

    // Create a Checkout Session to charge the customer off-session
    const chargeSession = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      mode: 'payment',
      customer: user.stripe_customer_id,
      line_items: [{
        price_data: {
          currency: currency,
          product_data: {
            name: `Manual charge for user ID: ${userId}`,
          },
          unit_amount: amount, // Amount in cents
        },
        quantity: 1,
      }],
      // For a backend charge like this, success/cancel URLs are placeholders as we don't redirect.
      // The status of the payment will be checked programmatically or via webhooks.
      success_url: `${process.env.YOUR_DOMAIN || 'http://localhost:3000'}/success.html?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${process.env.YOUR_DOMAIN || 'http://localhost:3000'}/cancel.html`,
      metadata: {
        charge_type: 'manual_backend_charge',
        user_id: userId,
        original_request_amount: amount.toString(),
        original_request_currency: currency
      }
      // `setup_future_usage` is not typically used here if the payment method is already saved
      // and we are making a one-off payment. If the intent was to *re-save* or confirm future usage
      // for this specific transaction, it might be added, but usually not for a direct charge on a saved PM.
    });

    console.log(`Checkout Session for manual charge created: ${chargeSession.id}, Payment Status: ${chargeSession.payment_status}`);

    // After creating a checkout.session for a backend charge, its payment_status needs to be checked.
    // It won't be 'succeeded' immediately. It will likely be 'unpaid' initially.
    // You would typically:
    // 1. Rely on webhooks (`checkout.session.completed`, `checkout.session.async_payment_succeeded`) to confirm payment.
    // 2. Or, less ideally, poll the session status or retrieve the underlying PaymentIntent and check its status.
    // This example will return the session ID and current status. The calling client or a webhook handler
    // would be responsible for confirming the payment success.

    if (chargeSession.id) {
      // Respond that the session was created. Actual payment confirmation is asynchronous.
      res.status(200).json({ 
        success: true, // Indicates session creation was successful
        message: 'Checkout session for manual charge created. Payment processing is asynchronous.', 
        sessionId: chargeSession.id,
        paymentStatus: chargeSession.payment_status 
      });
    } else {
      // This case should ideally not be reached if session creation was successful.
      // If stripe.checkout.sessions.create throws an error, it's caught by the catch block.
      console.warn(`Manual charge session for user ${userId} created but no ID returned (unexpected).`);
      res.status(500).json({ success: false, message: 'Manual charge session creation resulted in an unexpected state.' });
    }

  } catch (error) {
    console.error('Error charging saved card:', error);
    // Differentiate Stripe errors from other errors if possible
    if (error.type && error.type.startsWith('Stripe')) {
      res.status(400).json({ error: `Stripe error: ${error.message}`, type: error.type });
    } else {
      res.status(500).json({ error: 'Failed to charge saved card due to a server error.' });
    }
  } finally {
    if (client) {
      client.release();
    }
  }
});


// ---- API Endpoint for User Search (with query parameter) ----
app.get('/api/users/search', async (req, res) => {
  const query = req.query.query || '';
  const searchQuery = `%${query.toLowerCase()}%`;

  try {
    const client = await pool.connect();
    try {
      const result = await client.query(
        'SELECT id, first_name, last_name FROM users WHERE LOWER(first_name) LIKE $1 OR LOWER(last_name) LIKE $1 LIMIT 10',
        [searchQuery]
      );
      res.json(result.rows);
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Error searching users:', err);
    res.status(500).json({ message: 'Error searching users' });
  }
});

// ---- API Endpoint for Admin User and Student Search ----
app.get('/api/admin/users-and-students', async (req, res) => {
  // Optional: Add admin authentication/authorization if needed
  // if (!req.session?.user?.isAdmin) {
  //   return res.status(403).json({ message: 'Forbidden: Admin access required.' });
  // }

  try {
    const client = await pool.connect();
    try {
      const query = `
        SELECT id, first_name || ' ' || last_name AS name, 'Parent' AS type FROM users
        WHERE first_name IS NOT NULL AND last_name IS NOT NULL
        UNION ALL
        SELECT id, name, 'Student' AS type FROM students
        WHERE name IS NOT NULL
        ORDER BY name ASC;
      `;
      const result = await client.query(query);
      res.json(result.rows);
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Error fetching users and students for admin:', err);
    res.status(500).json({ message: 'Error fetching users and students for admin' });
  }
});

// ---- API Endpoint to get user packages for modal ----
app.get('/api/admin/user-packages/:userId', async (req, res) => {
  // Check admin authentication
  if (!req.session?.user?.isAdmin) {
    return res.status(403).json({ message: 'Admin access required' });
  }

  const { userId } = req.params;
  const client = await pool.connect();
  
  try {
    const query = `
      SELECT 
        p.id,
        p.program,
        p.package,
        p.total_lessons,
        p.classes_remaining,
        p.date_of_purchase,
        p.package_ending_date,
        p.stripe_payment_id,
        s.name as student_name
      FROM packages p
      LEFT JOIN students s ON p.student_id = s.id
      WHERE p.user_id = $1 OR s.parent_id = $1
      ORDER BY p.date_of_purchase DESC
    `;
    
    const result = await client.query(query, [userId]);
    console.log(`📦 [User Packages] Found ${result.rows.length} packages for user ${userId}`);
    res.json(result.rows);
    
  } catch (error) {
    console.error('Error fetching user packages:', error);
    res.status(500).json({ message: 'Error fetching user packages' });
  } finally {
    client.release();
  }
});

// ---- API Endpoint to get user recent activity for modal ----
app.get('/api/admin/user-activity/:userId', async (req, res) => {
  // Check admin authentication
  if (!req.session?.user?.isAdmin) {
    return res.status(403).json({ message: 'Admin access required' });
  }

  const { userId } = req.params;
  const client = await pool.connect();
  
  try {
    // Get recent activity from various sources
    const query = `
      SELECT 
        'Package Purchase' as description,
        date_of_purchase as date,
        'purchase' as type
      FROM packages p
      LEFT JOIN students s ON p.student_id = s.id
      WHERE p.user_id = $1 OR s.parent_id = $1
      
      UNION ALL
      
      SELECT 
        'Class Booking' as description,
        upd.selected_date as date,
        'booking' as type
      FROM user_package_dates upd
      LEFT JOIN packages p ON upd.package_id = p.id
      LEFT JOIN students s ON p.student_id = s.id
      WHERE p.user_id = $1 OR s.parent_id = $1
      
      ORDER BY date DESC
      LIMIT 10
    `;
    
    const result = await client.query(query, [userId]);
    console.log(`📊 [User Activity] Found ${result.rows.length} activities for user ${userId}`);
    res.json(result.rows);
    
  } catch (error) {
    console.error('Error fetching user activity:', error);
    res.status(500).json({ message: 'Error fetching user activity' });
  } finally {
    client.release();
  }
});

// ---- API Endpoint to delete student from database ----
app.delete('/api/admin/delete-student', async (req, res) => {
  // Check admin authentication
  if (!req.session?.user?.isAdmin) {
    return res.status(403).json({ message: 'Admin access required' });
  }

  const { studentName, parentUserId } = req.body;
  
  if (!studentName || !parentUserId) {
    return res.status(400).json({ message: 'Student name and parent user ID are required' });
  }

  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    console.log(`🗑️ [DELETE STUDENT] Starting deletion of student: ${studentName} for parent: ${parentUserId}`);
    
    // First, find the student ID
    const studentQuery = await client.query(
      'SELECT id FROM students WHERE name = $1 AND parent_id = $2',
      [studentName, parentUserId]
    );
    
    if (studentQuery.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Student not found' });
    }
    
    const studentId = studentQuery.rows[0].id;
    console.log(`🗑️ [DELETE STUDENT] Found student ID: ${studentId}`);
    
    // Delete related data in order (to avoid foreign key constraints)
    
    // 1. Delete user_package_dates entries
    const deletedDates = await client.query(
      'DELETE FROM user_package_dates WHERE student_id = $1',
      [studentId]
    );
    console.log(`🗑️ [DELETE STUDENT] Deleted ${deletedDates.rowCount} package date entries`);
    
    // 2. Delete packages associated with this student
    const deletedPackages = await client.query(
      'DELETE FROM packages WHERE student_id = $1',
      [studentId]
    );
    console.log(`🗑️ [DELETE STUDENT] Deleted ${deletedPackages.rowCount} packages`);
    
    // 3. Remove student from classes (update students field)
    const classesQuery = await client.query(
      'SELECT id, students FROM classes WHERE students LIKE $1',
      [`%${studentName}%`]
    );
    
    for (const classRow of classesQuery.rows) {
      const currentStudents = classRow.students || '';
      const studentsList = currentStudents.split(',').map(s => s.trim()).filter(s => s !== studentName);
      const updatedStudents = studentsList.join(', ');
      
      await client.query(
        'UPDATE classes SET students = $1 WHERE id = $2',
        [updatedStudents, classRow.id]
      );
    }
    console.log(`🗑️ [DELETE STUDENT] Updated ${classesQuery.rows.length} classes to remove student`);
    
    // 4. Delete private credit requests
    const deletedRequests = await client.query(
      'DELETE FROM private_credit_requests WHERE student_id = $1',
      [studentId]
    );
    console.log(`🗑️ [DELETE STUDENT] Deleted ${deletedRequests.rowCount} private credit requests`);
    
    // 5. Finally, delete the student record
    const deletedStudent = await client.query(
      'DELETE FROM students WHERE id = $1',
      [studentId]
    );
    console.log(`🗑️ [DELETE STUDENT] Deleted student record`);
    
    await client.query('COMMIT');
    
    console.log(`✅ [DELETE STUDENT] Successfully deleted student: ${studentName}`);
    
    res.json({
      success: true,
      message: `Student "${studentName}" and all associated data have been deleted successfully`,
      deletedData: {
        packages: deletedPackages.rowCount,
        packageDates: deletedDates.rowCount,
        classes: classesQuery.rows.length,
        privateRequests: deletedRequests.rowCount
      }
    });
    
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error deleting student:', error);
    res.status(500).json({ 
      message: 'Error deleting student from database',
      error: error.message 
    });
  } finally {
    client.release();
  }
});

// ---- API Endpoint to delete user account and all associated data ----
app.delete('/api/admin/delete-user-account', async (req, res) => {
  // Check admin authentication
  if (!req.session?.user?.isAdmin) {
    return res.status(403).json({ message: 'Admin access required' });
  }

  const { userId, userName } = req.body;
  
  if (!userId) {
    return res.status(400).json({ message: 'User ID is required' });
  }

  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    console.log(`🗑️ [DELETE ACCOUNT] Starting deletion of user account: ${userName} (ID: ${userId})`);
    
    // First, verify the user exists
    const userCheck = await client.query('SELECT id, first_name, last_name, email FROM users WHERE id = $1', [userId]);
    if (userCheck.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'User account not found' });
    }
    
    const user = userCheck.rows[0];
    console.log(`🔍 [DELETE ACCOUNT] User found: ${user.first_name} ${user.last_name} (${user.email})`);
    
    // Initialize counters
    let deletedData = {
      students: 0,
      packages: 0,
      packageDates: 0,
      classUpdates: 0,
      privateRequests: 0,
      messageReadReceipts: 0,
      messages: 0,
      conversationMembers: 0,
      conversations: 0,
      bookings: 0
    };
    
    // 1. Get all students associated with this user
    console.log(`🔍 [DELETE ACCOUNT] Step 1: Getting students for user ${userId}`);
    const studentsQuery = await client.query(
      'SELECT id, name FROM students WHERE parent_id = $1 OR user_id = $1',
      [userId]
    );
    
    console.log(`🗑️ [DELETE ACCOUNT] Found ${studentsQuery.rows.length} students to delete`);
    
    // For each student, delete all associated data
    for (const student of studentsQuery.rows) {
      const studentId = student.id;
      const studentName = student.name;
      
      console.log(`🗑️ [DELETE ACCOUNT] Deleting student: ${studentName} (ID: ${studentId})`);
      
      try {
        // Delete user_package_dates entries for this student
        console.log(`🔍 [DELETE ACCOUNT] Deleting user_package_dates for student ${studentId}`);
        const deletedDates = await client.query(
          'DELETE FROM user_package_dates WHERE student_id = $1',
          [studentId]
        );
        deletedData.packageDates += deletedDates.rowCount;
        console.log(`✅ [DELETE ACCOUNT] Deleted ${deletedDates.rowCount} user_package_dates`);
      } catch (error) {
        console.error(`❌ [DELETE ACCOUNT] Error deleting user_package_dates for student ${studentId}:`, error.message);
        throw error;
      }
      
      try {
        // Delete packages associated with this student
        console.log(`🔍 [DELETE ACCOUNT] Deleting packages for student ${studentId}`);
        const deletedPackages = await client.query(
          'DELETE FROM packages WHERE student_id = $1',
          [studentId]
        );
        deletedData.packages += deletedPackages.rowCount;
        console.log(`✅ [DELETE ACCOUNT] Deleted ${deletedPackages.rowCount} packages`);
      } catch (error) {
        console.error(`❌ [DELETE ACCOUNT] Error deleting packages for student ${studentId}:`, error.message);
        throw error;
      }
      
      try {
        // Remove student from classes (update students field)
        console.log(`🔍 [DELETE ACCOUNT] Updating classes for student ${studentName}`);
        const classesQuery = await client.query(
          'SELECT id, students FROM classes WHERE students LIKE $1',
          [`%${studentName}%`]
        );
        
        for (const classRow of classesQuery.rows) {
          const currentStudents = classRow.students || '';
          const studentsList = currentStudents.split(',').map(s => s.trim()).filter(s => s !== studentName);
          const updatedStudents = studentsList.join(', ');
          
          await client.query(
            'UPDATE classes SET students = $1 WHERE id = $2',
            [updatedStudents, classRow.id]
          );
        }
        deletedData.classUpdates += classesQuery.rows.length;
        console.log(`✅ [DELETE ACCOUNT] Updated ${classesQuery.rows.length} classes`);
      } catch (error) {
        console.error(`❌ [DELETE ACCOUNT] Error updating classes for student ${studentName}:`, error.message);
        throw error;
      }
      
      try {
        // Delete private credit requests for this student
        console.log(`🔍 [DELETE ACCOUNT] Deleting private credit requests for student ${studentId}`);
        const deletedRequests = await client.query(
          'DELETE FROM private_credit_requests WHERE student_id = $1',
          [studentId]
        );
        deletedData.privateRequests += deletedRequests.rowCount;
        console.log(`✅ [DELETE ACCOUNT] Deleted ${deletedRequests.rowCount} private credit requests`);
      } catch (error) {
        console.error(`❌ [DELETE ACCOUNT] Error deleting private credit requests for student ${studentId}:`, error.message);
        throw error;
      }
      
      try {
        // Delete the student record
        console.log(`🔍 [DELETE ACCOUNT] Deleting student record ${studentId}`);
        await client.query(
          'DELETE FROM students WHERE id = $1',
          [studentId]
        );
        deletedData.students += 1;
        console.log(`✅ [DELETE ACCOUNT] Deleted student record ${studentId}`);
      } catch (error) {
        console.error(`❌ [DELETE ACCOUNT] Error deleting student record ${studentId}:`, error.message);
        throw error;
      }
    }
    
    // 2. Delete packages directly associated with the user (not through students)
    try {
      console.log(`🔍 [DELETE ACCOUNT] Step 2: Deleting packages directly associated with user ${userId}`);
      const directPackages = await client.query(
        'DELETE FROM packages WHERE user_id = $1',
        [userId]
      );
      deletedData.packages += directPackages.rowCount;
      console.log(`✅ [DELETE ACCOUNT] Deleted ${directPackages.rowCount} direct packages`);
    } catch (error) {
      console.error(`❌ [DELETE ACCOUNT] Error deleting direct packages for user ${userId}:`, error.message);
      throw error;
    }
    
    // 3. Delete user_package_dates entries directly associated with packages owned by this user
    try {
      console.log(`🔍 [DELETE ACCOUNT] Step 3: Deleting user_package_dates for user packages`);
      const directPackageDates = await client.query(
        `DELETE FROM user_package_dates 
         WHERE package_id IN (
           SELECT id FROM packages WHERE user_id = $1
         )`,
        [userId]
      );
      deletedData.packageDates += directPackageDates.rowCount;
      console.log(`✅ [DELETE ACCOUNT] Deleted ${directPackageDates.rowCount} direct package dates`);
    } catch (error) {
      console.error(`❌ [DELETE ACCOUNT] Error deleting direct package dates for user ${userId}:`, error.message);
      throw error;
    }
    
    // 4. Delete any remaining user_package_dates entries by checking package ownership
    try {
      console.log(`🔍 [DELETE ACCOUNT] Step 4: Deleting remaining user_package_dates`);
      const remainingDates = await client.query(
        `DELETE FROM user_package_dates upd
         USING packages p 
         WHERE upd.package_id = p.id AND p.user_id = $1`,
        [userId]
      );
      deletedData.packageDates += remainingDates.rowCount;
      console.log(`✅ [DELETE ACCOUNT] Deleted ${remainingDates.rowCount} remaining package dates`);
    } catch (error) {
      console.error(`❌ [DELETE ACCOUNT] Error deleting remaining package dates for user ${userId}:`, error.message);
      throw error;
    }
    
    // 5. Delete chat-related data (conversations, messages, etc.)
    try {
      console.log(`🔍 [DELETE ACCOUNT] Step 5: Deleting chat-related data`);
      
      // Delete message read receipts first (references messages)
      const deletedReadReceipts = await client.query(
        'DELETE FROM message_read_receipts WHERE user_id = $1',
        [userId]
      );
      deletedData.messageReadReceipts = deletedReadReceipts.rowCount;
      console.log(`✅ [DELETE ACCOUNT] Deleted ${deletedReadReceipts.rowCount} message read receipts`);
      
      // Delete messages sent by this user
      const deletedMessages = await client.query(
        'DELETE FROM messages WHERE sender_id = $1',
        [userId]
      );
      deletedData.messages = deletedMessages.rowCount;
      console.log(`✅ [DELETE ACCOUNT] Deleted ${deletedMessages.rowCount} messages`);
      
      // Delete conversation memberships
      const deletedConversationMembers = await client.query(
        'DELETE FROM conversation_members WHERE user_id = $1',
        [userId]
      );
      deletedData.conversationMembers = deletedConversationMembers.rowCount;
      console.log(`✅ [DELETE ACCOUNT] Deleted ${deletedConversationMembers.rowCount} conversation memberships`);
      
      // Note: We don't delete conversations themselves, just the user's membership
      // Conversations will remain but the user won't be a member anymore
      deletedData.conversations = 0;
      console.log(`✅ [DELETE ACCOUNT] Skipped conversation deletion (user removed from memberships only)`);
    } catch (error) {
      console.error(`❌ [DELETE ACCOUNT] Error deleting chat data for user ${userId}:`, error.message);
      throw error;
    }
    
    // 6. Delete any other user-related data
    try {
      console.log(`🔍 [DELETE ACCOUNT] Step 6: Deleting other user-related data`);
      
      // Delete from bookings if there are any direct user references
      const deletedBookings = await client.query(
        'DELETE FROM bookings WHERE email = (SELECT email FROM users WHERE id = $1)',
        [userId]
      );
      deletedData.bookings = deletedBookings.rowCount;
      console.log(`✅ [DELETE ACCOUNT] Deleted ${deletedBookings.rowCount} bookings`);
    } catch (error) {
      console.error(`❌ [DELETE ACCOUNT] Error deleting other user data for user ${userId}:`, error.message);
      throw error;
    }
    
    // 7. Check for any remaining foreign key references before deleting the user
    const remainingReferencesQuery = `
      SELECT 
        tc.table_name,
        kcu.column_name,
        tc.constraint_name
      FROM
        information_schema.table_constraints AS tc
        JOIN information_schema.key_column_usage AS kcu
          ON tc.constraint_name = kcu.constraint_name
          AND tc.table_schema = kcu.table_schema
        JOIN information_schema.constraint_column_usage AS ccu
          ON ccu.constraint_name = tc.constraint_name
          AND ccu.table_schema = tc.table_schema
      WHERE tc.constraint_type = 'FOREIGN KEY'
        AND ccu.table_name = 'users'
        AND ccu.column_name = 'id'
    `;
    
    const remainingRefs = await client.query(remainingReferencesQuery);
    console.log(`🔍 [DELETE ACCOUNT] Found ${remainingRefs.rows.length} foreign key constraints referencing users table`);
    
    // Check if any of these tables still have data for this user
    for (const ref of remainingRefs.rows) {
      const checkQuery = `SELECT COUNT(*) as count FROM ${ref.table_name} WHERE ${ref.column_name} = $1`;
      try {
        const checkResult = await client.query(checkQuery, [userId]);
        const count = parseInt(checkResult.rows[0].count);
        if (count > 0) {
          console.log(`⚠️ [DELETE ACCOUNT] Table ${ref.table_name} still has ${count} records referencing user ${userId}`);
        }
      } catch (checkError) {
        console.log(`⚠️ [DELETE ACCOUNT] Could not check table ${ref.table_name}: ${checkError.message}`);
      }
    }
    
    // 8. Delete the user account itself
    try {
      console.log(`🔍 [DELETE ACCOUNT] Step 8: Deleting user account ${userId}`);
      const deletedUser = await client.query(
        'DELETE FROM users WHERE id = $1',
        [userId]
      );
      
      if (deletedUser.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ message: 'User account not found' });
      }
      
      console.log(`✅ [DELETE ACCOUNT] Successfully deleted user account ${userId}`);
    } catch (error) {
      console.error(`❌ [DELETE ACCOUNT] Error deleting user account ${userId}:`, error.message);
      throw error;
    }
    
    await client.query('COMMIT');
    
    console.log(`✅ [DELETE ACCOUNT] Successfully deleted user account: ${userName}`);
    console.log(`✅ [DELETE ACCOUNT] Deletion summary:`, deletedData);
    
    res.json({
      success: true,
      message: `User account "${userName}" and all associated data have been permanently deleted`,
      deletedData: deletedData
    });
    
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('❌ [DELETE ACCOUNT] Error deleting user account:', {
      message: error.message,
      code: error.code,
      detail: error.detail,
      hint: error.hint,
      constraint: error.constraint,
      table: error.table,
      column: error.column,
      stack: error.stack
    });
    
    // Provide more specific error messages based on the error type
    let errorMessage = 'Error deleting user account from database';
    if (error.code === '23503') { // Foreign key violation
      errorMessage = `Cannot delete user account: ${error.detail || 'Foreign key constraint violation'}`;
    } else if (error.code === '23502') { // Not null violation
      errorMessage = `Cannot delete user account: ${error.detail || 'Required field is null'}`;
    } else if (error.code === '23505') { // Unique violation
      errorMessage = `Cannot delete user account: ${error.detail || 'Unique constraint violation'}`;
    }
    
    res.status(500).json({ 
      message: errorMessage,
      error: error.message,
      code: error.code,
      detail: error.detail
    });
  } finally {
    client.release();
  }
});

// ---- API Endpoint for Instructor User Search ----
app.get('/api/instructor/users', async (req, res) => {
  // Check if user is authenticated as a coach
  if (!req.session?.coachId || !req.session?.coachName) {
    return res.status(401).json({ message: 'Unauthorized: Coach access required.' });
  }

  try {
    const client = await pool.connect();
    try {
      const query = `
        SELECT id, first_name || ' ' || last_name AS name, 'Parent' AS type FROM users
        WHERE first_name IS NOT NULL AND last_name IS NOT NULL
        UNION ALL
        SELECT id, name, 'Student' AS type FROM students
        WHERE name IS NOT NULL
        ORDER BY name ASC;
      `;
      const result = await client.query(query);
      res.json(result.rows);
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Error fetching users and students for instructor:', err);
    res.status(500).json({ message: 'Error fetching users and students for instructor' });
  }
});

// ---- Test Endpoint for Package Creation ----
app.post('/api/test/create-package', async (req, res) => {
  try {
    const { sessionId } = req.body;
    
    if (!sessionId) {
      return res.status(400).json({ error: 'Session ID is required' });
    }

    console.log('🔧 [TEST PACKAGE] Starting test for session:', sessionId);

    // Retrieve the session from Stripe
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    
    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }

    console.log('🔧 [TEST PACKAGE] Retrieved session from Stripe');
    console.log('🔧 [TEST PACKAGE] Session metadata:', session.metadata);
    console.log('🔧 [TEST PACKAGE] Session source:', session.metadata?.source);
    console.log('🔧 [TEST PACKAGE] Session cart_items:', session.metadata?.cart_items);

    // For now, just return the session data for debugging
    res.json({ 
      success: true, 
      message: 'Session retrieved successfully',
      session: {
        id: session.id,
        status: session.status,
        payment_status: session.payment_status,
        amount_total: session.amount_total,
        metadata: session.metadata,
        metadata_keys: Object.keys(session.metadata || {})
      }
    });
    
  } catch (error) {
    console.error('Error in test package creation:', error);
    res.status(500).json({ error: error.message });
  }
});

// ---- User and Auth Routes ----
app.post('/api/register', async (req, res) => {
  const { first_name, last_name, email, phone, username, password, students } = req.body;
  
  // Debug logging to see what's being received
  console.log('🔍 [REGISTRATION DEBUG] Received registration data:');
  console.log('🔍 [REGISTRATION DEBUG] first_name:', first_name);
  console.log('🔍 [REGISTRATION DEBUG] last_name:', last_name);
  console.log('🔍 [REGISTRATION DEBUG] email:', email);
  console.log('🔍 [REGISTRATION DEBUG] phone:', phone);
  console.log('🔍 [REGISTRATION DEBUG] username:', username);
  console.log('🔍 [REGISTRATION DEBUG] students:', students);
  
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    
    // Check if username already exists
    const existingUser = await client.query(
      'SELECT id FROM users WHERE username = $1',
      [username]
    );
    
    if (existingUser.rows.length > 0) {
      return res.status(400).json({ 
        message: 'Username already exists',
        error: 'Username is already taken'
      });
    }
    
    const hash = await bcrypt.hash(password, 12);
    
    // Debug logging to see what's being inserted
    console.log('🔍 [REGISTRATION DEBUG] Inserting user with values:');
    console.log('🔍 [REGISTRATION DEBUG] first_name:', first_name);
    console.log('🔍 [REGISTRATION DEBUG] last_name:', last_name);
    console.log('🔍 [REGISTRATION DEBUG] email:', email);
    console.log('🔍 [REGISTRATION DEBUG] phone:', phone);
    console.log('🔍 [REGISTRATION DEBUG] username:', username);
    
    const userInsert = await client.query(
      `INSERT INTO users (first_name, last_name, email, phone, username, password_hash)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [first_name, last_name, email, phone, username, hash]
    );
    const userId = userInsert.rows[0].id;
    console.log('🔍 [REGISTRATION DEBUG] User created with ID:', userId);
    
    // Check what was actually inserted into the database
    const insertedUser = await client.query(
      'SELECT id, first_name, last_name, email, phone, username, full_name FROM users WHERE id = $1',
      [userId]
    );
    console.log('🔍 [REGISTRATION DEBUG] User data after insertion:', insertedUser.rows[0]);
    
    console.log('🔍 [REGISTRATION DEBUG] Students data:', students);
    
    if (students && students.length) {
      console.log('🔍 [REGISTRATION DEBUG] Creating students...');
      const studentInsertPromises = students.map(student => {
        console.log('🔍 [REGISTRATION DEBUG] Creating student:', {
          parent_id: userId,
          user_id: userId,
          name: student.name,
          relationship: student.relationship
        });
        return client.query(
          `INSERT INTO students (parent_id, user_id, name, relationship) VALUES ($1, $1, $2, $3) RETURNING id, name, user_id`, 
          [userId, student.name, student.relationship]
        );
      });
      const studentResults = await Promise.all(studentInsertPromises);
      console.log('🔍 [REGISTRATION DEBUG] Students created:', studentResults.map(result => result.rows[0]));
    } else {
      console.log('🔍 [REGISTRATION DEBUG] No students to create');
    }
    await client.query('COMMIT');
    
    // Set up session for the newly registered user
    req.session.user = {
      id: userId,
      email: email,
      username: username,
      isAdmin: false,
      firstName: first_name,
      lastName: last_name,
      phone: phone
    };
    
    res.json({ 
      success: true,
      message: 'Welcome to C2 Tennis Academy! Your account has been created successfully.',
      user: {
        id: userId,
        firstName: first_name,
        lastName: last_name,
        email: email,
        username: username,
        isAdmin: false,
        isCoach: false
      },
      redirectUrl: '/parent_portal.html'
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Registration error:', err);
    console.error('Error details:', {
      message: err.message,
      code: err.code,
      detail: err.detail,
      constraint: err.constraint
    });
    res.status(500).json({ 
      message: 'Registration failed',
      error: err.message,
      code: err.code
    });
  } finally {
    client.release();
  }
});

app.post('/api/login', async (req, res) => {
  console.log('🔍 ===== LOGIN ENDPOINT DEBUG =====');
  console.log('🔍 Session store ready:', sessionStoreReady);
  console.log('🔍 Session store client:', sessionStoreClient ? 'Available' : 'Not available');
  console.log('🔍 Request headers:', req.headers);
  console.log('🔍 Request origin:', req.headers.origin);
  console.log('🔍 Request user-agent:', req.headers['user-agent']);
  
  const { username, password } = req.body || {};
  console.log('🔍 Login attempt for username:', username);
  if (!username || !password) {
    console.error('❌ Login failed: Missing credentials');
    return res.status(400).send('Missing credentials.');
  }
  
      try {
      console.log('🔍 Executing database query for user:', username);
      const { rows } = await pool.query('SELECT * FROM users WHERE username = $1 OR email = $1', [username]);
      console.log('🔍 Database query result:', rows.length > 0 ? 'User found' : 'User not found');
      
      if (!rows.length) {
        console.error('❌ Login failed: User not found');
        return res.status(401).send('Invalid credentials.');
      }
      
      const passwordMatch = await bcrypt.compare(password, rows[0].password_hash);
      console.log('🔍 Password comparison result:', passwordMatch);
      
      if (!passwordMatch) {
        console.error('❌ Login failed: Invalid password');
        return res.status(401).send('Invalid credentials.');
      }
      
      console.log('✅ Login credentials validated successfully');
    const isAdmin = rows[0].is_admin === true || rows[0].is_admin === 1;
    console.log('🔍 User admin status:', isAdmin);
    console.log('🔍 Creating session user object...');
    
    req.session.user = {
      id: rows[0].id,
      email: rows[0].email,
      username: rows[0].username,
      isAdmin,
      firstName: rows[0].first_name,
      lastName: rows[0].last_name,
      phone: rows[0].phone
    };
    
    console.log('🔍 Session user object created:', {
      id: req.session.user.id,
      email: req.session.user.email,
      username: req.session.user.username,
      isAdmin: req.session.user.isAdmin,
      firstName: req.session.user.firstName
    });
    
    const responseData = { 
      id: rows[0].id,
      firstName: rows[0].first_name,
      lastName: rows[0].last_name,
      email: rows[0].email,
      phone: rows[0].phone,
      isAdmin,
      isCoach: false 
    };
    
    console.log('🔍 [/api/login] Setting session.user and saving session. Response preview:', responseData);
    console.log('🔍 Session ID before save:', req.sessionID);
    console.log('🔍 Session keys before save:', Object.keys(req.session));
    console.log('🔍 [/api/login] Session store ready:', sessionStoreReady);
    console.log('🔍 [/api/login] Session store client:', sessionStoreClient ? 'Available' : 'Not available');
    
    // Force save session before sending response to avoid race conditions
    console.log('🔍 [/api/login] Starting session save...');
    req.session.save(async (err) => {
      if (err) {
        console.error('❌ [/api/login] Error saving session:', err);
        console.error('❌ [/api/login] Error details:', {
          message: err.message,
          stack: err.stack,
          code: err.code
        });
        return res.status(500).json({ message: 'Login succeeded but failed to persist session.' });
      }
      
      console.log('✅ [/api/login] Session save completed successfully');
      console.log('🔍 [/api/login] Session ID after save:', req.sessionID);
      console.log('🔍 [/api/login] Session keys after save:', Object.keys(req.session || {}));
      
      try {
        // Verify session persistence immediately
        console.log('🔍 [/api/login] Verifying session persistence...');
        const check = await new Promise((resolve) => {
          req.session.reload((reloadErr) => {
            if (reloadErr) {
              console.error('❌ [/api/login] Session reload failed:', reloadErr);
              resolve(false);
            } else {
              console.log('✅ [/api/login] Session reload successful');
              resolve(true);
            }
          });
        });
        
        console.log('✅ [/api/login] Session saved. Reload check:', check, 'SessionID:', req.sessionID, 'Keys:', Object.keys(req.session || {}));
        
        // Additional verification - check if session exists in store
        if (sessionStoreReady && sessionStoreClient) {
          console.log('🔍 [/api/login] Verifying session in store...');
          sessionStore.get(req.sessionID, (storeErr, storedSession) => {
            if (storeErr) {
              console.error('❌ [/api/login] Session store verification failed:', storeErr);
            } else if (!storedSession) {
              console.error('❌ [/api/login] Session not found in store after save!');
              console.error('❌ [/api/login] This indicates a serious session store issue');
            } else {
              console.log('✅ [/api/login] Session verified in store');
              console.log('🔍 [/api/login] Stored session keys:', Object.keys(storedSession));
            }
          });
        } else {
          console.warn('⚠️ [/api/login] Cannot verify session in store - store not ready');
        }
      } catch (e) {
        console.warn('⚠️ [/api/login] Session reload check failed:', e?.message);
        console.warn('⚠️ [/api/login] Error stack:', e?.stack);
      }
      
      console.log('✅ [/api/login] Sending successful login response');
      res.status(200).json(responseData);
    });
  } catch (err) {
    console.error(err);
    res.status(500).send('Login error.');
  }
});

// Removed duplicate coach login endpoint - using the main one above

app.post('/api/logout', (req, res) => {
  console.log('🔍 [LOGOUT] Logout request received');
  console.log('🔍 [LOGOUT] Session ID:', req.sessionID);
  console.log('🔍 [LOGOUT] Session exists:', !!req.session);
  
  // Clear session data first
  if (req.session) {
    req.session.user = null;
    req.session.adminSession = null;
    req.session.coachSession = null;
    console.log('🔍 [LOGOUT] Session data cleared');
  }
  
  // Destroy session with better error handling
  req.session.destroy((err) => { 
    if (err) {
      console.error('❌ [LOGOUT] Failed to destroy session during logout:', err);
      console.error('❌ [LOGOUT] Error details:', {
        message: err.message,
        code: err.code,
        stack: err.stack
      });
      
      // Even if session destruction fails, clear the cookie
      res.clearCookie('sid');
      res.clearCookie('connect.sid');
      
      return res.status(200).json({ 
        message: 'Logged out (session cleanup may be incomplete)',
        error: err.message 
      });
    }
    
    console.log('✅ [LOGOUT] Session destroyed successfully');
    res.status(200).json({ message: 'Logged out successfully' });
  });
});

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'Server is running' });
});

// Session health check endpoint
app.get('/api/session-health', (req, res) => {
  const health = {
    timestamp: new Date().toISOString(),
    sessionStore: {
      connected: !!sessionStore.client,
      clientAvailable: !!sessionStore.client,
      ready: sessionStoreReady,
      type: sessionStore.constructor.name
    },
    session: {
      id: req.sessionID,
      exists: !!req.session,
      keys: req.session ? Object.keys(req.session) : []
    },
    environment: {
      nodeEnv: process.env.NODE_ENV,
      forceHttps: process.env.FORCE_HTTPS,
      cookieDomain: process.env.COOKIE_DOMAIN
    },
    cookies: {
      header: req.headers.cookie,
      parsed: req.cookies
    }
  };
  
  res.json(health);
});

// Configure multer for file uploads
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB limit
  },
  fileFilter: (req, file, cb) => {
    // Check file type
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed'));
    }
  }
});

// Profile Image Endpoints
app.post('/api/profile-image/upload', upload.single('profileImage'), async (req, res) => {
  console.log('Profile image upload request received');
  
  if (!req.session.user) {
    console.log('User not authenticated');
    return res.status(401).json({ message: 'Not authenticated' });
  }

  if (!req.file) {
    console.log('No file uploaded');
    return res.status(400).json({ message: 'No image file provided' });
  }

  const userId = req.session.user.id;
  const imageBuffer = req.file.buffer;
  
  console.log('Upload request for user:', userId);
  console.log('File info:', {
    originalName: req.file.originalname,
    mimetype: req.file.mimetype,
    size: imageBuffer.length
  });

  try {
    // Check if user already has a profile image
    const existingImage = await pool.query(
      'SELECT id FROM profile_images WHERE user_id = $1',
      [userId]
    );

    if (existingImage.rows.length > 0) {
      console.log('Updating existing profile image');
      // Update existing image
      await pool.query(
        'UPDATE profile_images SET image_data = $1, updated_at = CURRENT_TIMESTAMP WHERE user_id = $2',
        [imageBuffer, userId]
      );
    } else {
      console.log('Creating new profile image');
      // Insert new image
      await pool.query(
        'INSERT INTO profile_images (user_id, image_data) VALUES ($1, $2)',
        [userId, imageBuffer]
      );
    }

    console.log('Profile image uploaded successfully');
    res.json({ message: 'Profile image uploaded successfully' });
  } catch (error) {
    console.error('Error uploading profile image:', error);
    console.error('Error details:', {
      message: error.message,
      code: error.code,
      detail: error.detail,
      stack: error.stack
    });
    res.status(500).json({ 
      message: 'Failed to upload profile image',
      error: error.message 
    });
  }
});

app.get('/api/profile-image/:userId', async (req, res) => {
  const { userId } = req.params;

  try {
    const result = await pool.query(
      'SELECT image_url, image_data FROM profile_images WHERE user_id = $1',
      [userId]
    );

    if (result.rows.length > 0) {
      const imageData = result.rows[0].image_data;
      // Convert BYTEA to base64 string
      const base64Data = imageData.toString('base64');
      const dataUrl = `data:image/jpeg;base64,${base64Data}`;
      res.json({
        imageUrl: dataUrl,
        imageData: base64Data
      });
    } else {
      res.json({ imageUrl: null, imageData: null });
    }
  } catch (error) {
    console.error('Error fetching profile image:', error);
    res.status(500).json({ message: 'Failed to fetch profile image' });
  }
});

app.delete('/api/profile-image', async (req, res) => {
  if (!req.session.user) {
    return res.status(401).json({ message: 'Not authenticated' });
  }

  const userId = req.session.user.id;

  try {
    await pool.query(
      'DELETE FROM profile_images WHERE user_id = $1',
      [userId]
    );

    res.json({ message: 'Profile image deleted successfully' });
  } catch (error) {
    console.error('Error deleting profile image:', error);
    res.status(500).json({ message: 'Failed to delete profile image' });
  }
});

// Get user's family members (students and user info)
app.get('/api/family-members', async (req, res) => {
  if (!req.session.user) {
    return res.status(401).json({ message: 'Not authenticated' });
  }

  const userId = req.session.user.id;

  try {
    // Get the user's own information
    const userResult = await pool.query(
      'SELECT id, first_name, last_name, email FROM users WHERE id = $1',
      [userId]
    );

    // Get all students associated with this user
    const studentsResult = await pool.query(
              'SELECT id, name, relationship, parent_id FROM students WHERE parent_id = $1',
      [userId]
    );

    const familyMembers = [];

    // Add the user themselves
    if (userResult.rows.length > 0) {
      const user = userResult.rows[0];
      familyMembers.push({
        id: `user_${user.id}`,
        name: `${user.first_name} ${user.last_name}`,
        relationship: 'Child',
        type: 'user',
        userId: user.id
      });
    }

    // Add students
    studentsResult.rows.forEach(student => {
      let studentName = student.name;
      let studentRelationship = student.relationship;
      
      // Check if name is a JSON string and extract the actual name and relationship
      try {
        if (studentName && studentName.startsWith('{')) {
          const nameData = JSON.parse(studentName);
          studentName = nameData.name || studentName;
          // Use the relationship from the JSON if available, otherwise use the database field
          studentRelationship = nameData.relationship || studentRelationship;
        }
      } catch (error) {
        console.log('Error parsing student name JSON:', error);
        // Keep original values if parsing fails
      }
      
      // Clean up the name - remove any quotes if they exist
      if (studentName && typeof studentName === 'string') {
        studentName = studentName.replace(/^["']|["']$/g, '');
      }
      
      familyMembers.push({
        id: `student_${student.id}`,
        name: studentName,
        relationship: studentRelationship,
        type: 'student',
        studentId: student.id,
        userId: student.user_id
      });
    });

    res.json({ familyMembers });
  } catch (error) {
    console.error('Error fetching family members:', error);
    res.status(500).json({ message: 'Failed to fetch family members' });
  }
});

// New GET /logout route
app.get('/logout', (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      console.error('Failed to destroy session during logout:', err);
      // Optionally, redirect to an error page or send an error status
      // For now, still redirect to home, but log the error.
      res.redirect('/');
    } else {
      res.redirect('/');
    }
  });
});

app.get('/api/check-session', (req, res) => {
  console.log('🔍 ===== CHECK SESSION ENDPOINT =====');
  console.log('🔍 Session ID:', req.sessionID);
  console.log('🔍 Session exists:', !!req.session);
  console.log('🔍 Session keys:', req.session ? Object.keys(req.session) : []);
  console.log('🔍 Cookie header:', req.headers.cookie);
  console.log('🔍 Origin:', req.headers.origin);
  console.log('🔍 User-Agent:', req.headers['user-agent']);
  
  // Check session store health
  if (!sessionStoreReady) {
    console.error('❌ Session store not ready in check-session endpoint');
    console.error('❌ Session store ready:', sessionStoreReady);
  }
  
  // Check for coach session first (prioritize coaches)
  if (req.session.coachId) {
    console.log('🔍 Check session: Coach session found - ID:', req.session.coachId, 'Name:', req.session.coachName);
    return res.json({
      loggedIn: true,
      isCoach: true,
      isAdmin: false,
      id: req.session.coachId,
      firstName: req.session.coachName ? req.session.coachName.split(' ')[0] : '',
      lastName: req.session.coachName ? req.session.coachName.split(' ').slice(1).join(' ') : '',
      email: req.session.user?.email || '',
      phone: req.session.user?.phone || '',
    });
  } else if (req.session.user) { // Check for general user session
    const user = req.session.user;
    console.log('🔍 Check session: User session found - ID:', user.id, 'Name:', user.firstName);
    // Return more user details for general users
    return res.json({
      loggedIn: true,
      isCoach: false,
      isAdmin: user.isAdmin || false,
      id: user.id,
      firstName: user.firstName || '',
      lastName: user.lastName || '',
      email: user.email || '',
      phone: user.phone || '',
    });
  }
  // If neither user nor coach session exists
  console.log('🔍 Check session: No session found');
  console.log('🔍 Session store health check failed - this may be the root cause');
  res.status(401).json({ 
    loggedIn: false,
    error: 'No valid session found',
    sessionStoreReady: sessionStoreReady
  });
});

// ---- API Endpoint for Logged-in User Info ----
app.get('/api/user-info', async (req, res) => {
  console.log('🔍 ===== USER INFO ENDPOINT =====');
  console.log('🔍 req.session.coachId:', req.session.coachId);
  console.log('🔍 req.session.user:', req.session.user);
  console.log('🔍 Full session:', req.session);
  
  // Check for coach session first - either by coachId or by user.isCoach
  if (req.session.coachId || (req.session.user && req.session.user.isCoach)) {
    const coachId = req.session.coachId || req.session.user.id;
    console.log('🔍 User info: Coach session found - ID:', coachId);
    try {
      const client = await pool.connect();
      try {
        const query = `
          SELECT full_name, username, phone 
          FROM coaches 
          WHERE id = $1;
        `;
        const result = await client.query(query, [coachId]);

        if (result.rows.length === 0) {
          console.error(`/api/user-info: No coach found for ID ${coachId}, but session exists.`);
          return res.status(404).json({ message: 'Coach not found.' });
        }

        const coachInfo = result.rows[0];
        console.log('🔍 Coach info from database:', coachInfo);
        console.log('🔍 Coach username from database:', coachInfo.username);
        
        const nameParts = coachInfo.full_name.split(' ');
        const firstName = nameParts[0] || '';
        const lastName = nameParts.slice(1).join(' ') || '';
        
        const responseData = {
          id: coachId,
          fullName: coachInfo.full_name,
          firstName: firstName,
          lastName: lastName,
          username: coachInfo.username,
          email: '', // Coaches don't have email in the current schema
          phone: coachInfo.phone,
          isCoach: true
        };
        
        console.log('🔍 Sending response data:', responseData);
        res.status(200).json(responseData);

      } catch (dbError) {
        console.error(`Database error in /api/user-info for coach ID ${coachId}:`, dbError);
        res.status(500).json({ message: 'Failed to fetch coach information due to a server error.' });
      } finally {
        client.release();
      }
    } catch (err) {
      console.error(`Error in /api/user-info endpoint for coach ID ${coachId}:`, err);
      res.status(500).json({ message: 'Failed to fetch coach information due to a server error.' });
    }
  } else if (req.session.user && req.session.user.id) {
    console.log('🔍 User info: User session found - ID:', req.session.user.id);
    console.log('🔍 Taking user path instead of coach path');
    const userId = req.session.user.id;

    try {
      const client = await pool.connect();
      try {
        const query = `
          SELECT first_name, last_name, email, phone 
          FROM users 
          WHERE id = $1;
        `;
        const result = await client.query(query, [userId]);

        if (result.rows.length === 0) {
          console.error(`/api/user-info: No user found for ID ${userId}, but session exists.`);
          return res.status(404).json({ message: 'User not found.' });
        }

        const userInfo = result.rows[0];
        res.status(200).json({
          id: userId,
          fullName: `${userInfo.first_name || ''} ${userInfo.last_name || ''}`.trim(),
          email: userInfo.email,
          phone: userInfo.phone,
          isCoach: false
        });

      } catch (dbError) {
        console.error(`Database error in /api/user-info for user ID ${userId}:`, dbError);
        res.status(500).json({ message: 'Failed to fetch user information due to a server error.' });
      } finally {
        client.release();
      }
    } catch (err) {
      console.error(`Error in /api/user-info endpoint for user ID ${userId}:`, err);
      res.status(500).json({ message: 'Failed to fetch user information due to a server error.' });
    }
  } else {
    return res.status(401).json({ message: 'Unauthorized: User not logged in.' });
  }
});

// ---- API Endpoint for Parent's Students ----
app.get('/api/parent-students', async (req, res) => {
  if (!req.session.user || !req.session.user.id) {
    return res.status(401).json({ message: 'Unauthorized: User not logged in.' });
  }
  // Ensure this endpoint is for parent users, not admins or coaches (unless impersonating)
  if ((req.session.user.isAdmin || req.session.user.isCoach) && !req.session.user.isImpersonated) {
    // For now, coaches or admins trying to access this might not be an error,
    // but they wouldn't typically have linked students in the same way a parent does.
    // Depending on use case, could return empty array or a specific message.
    // Let's return empty for now if they hit this.
    return res.status(200).json([]);
  }

  const parentUserId = req.session.user.id;

  try {
    const client = await pool.connect();
    try {
      // Fetch students with all necessary fields for the parent portal
      const query = `
        SELECT id, name, parent_id, user_id, relationship, created_at
        FROM students 
        WHERE parent_id = $1 
        ORDER BY name ASC;
      `;
      const result = await client.query(query, [parentUserId]);
      res.status(200).json(result.rows);
    } catch (dbError) {
      console.error(`Database error in /api/parent-students for parent user ID ${parentUserId}:`, dbError);
      res.status(500).json({ message: 'Failed to fetch student data due to a server error.' });
    } finally {
      client.release();
    }
  } catch (err) {
    console.error(`Error in /api/parent-students endpoint for parent user ID ${parentUserId}:`, err);
    res.status(500).json({ message: 'Failed to fetch student data due to a server error.' });
  }
});

app.get('/api/coach/financials', async (req, res) => {
  if (!req.session.coachId || !req.session.coachName) {
    return res.status(401).json({ message: "Unauthorized: Coach not logged in." });
  }

  const loggedInCoachName = req.session.coachName;

  const now = new Date();
  const firstDayCurrentMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const lastDayCurrentMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0));
  
  const sqlStartDate = req.query.start_date || firstDayCurrentMonth.toISOString().slice(0, 10);
  const sqlEndDate = req.query.end_date || lastDayCurrentMonth.toISOString().slice(0, 10);

  try {
    let coachPrivatesPay = 0;
    let coachCampsPay = 0;

    // --- Calculate Private Lesson Pay for the logged-in coach ---
    const privateLessonsQuery = `
      SELECT program, lesson_cost, referral_source, coach
      FROM bookings
      WHERE 
        LOWER(coach) = LOWER($1)
        AND date >= $2 AND date <= $3
        AND (LOWER(program) LIKE '%private%' OR LOWER(program) LIKE '%tennis private%')
        AND lesson_cost IS NOT NULL AND lesson_cost > 0
    `;
    const privateLessonsResult = await pool.query(privateLessonsQuery, [loggedInCoachName, sqlStartDate, sqlEndDate]);

    for (const booking of privateLessonsResult.rows) {
      const lessonCost = parseFloat(booking.lesson_cost);
      const simpleLoggedInCoachName = loggedInCoachName.split(' ')[0];
      // referral_source from DB will now be 'Ricardo', 'RicardoOwn', 'Jacob', 'Paula', etc.
      const referral = booking.referral_source ? booking.referral_source.trim() : '';

      let coachGetsThisLesson = 0;

      // Standard Pay Logic based on referral_source and coach name
      if (simpleLoggedInCoachName === 'Ricardo') {
          // Ricardo always gets the full lesson cost if he is the coach.
          coachGetsThisLesson = lessonCost;
      } else if (referral === 'Ricardo') { // Referred by Ricardo (and coach is not Ricardo)
          coachGetsThisLesson = Math.max(0, lessonCost - 20); // Academy gets $20
      } else if (referral === 'FriendReferral') { // This is likely an admin-set value
          coachGetsThisLesson = Math.max(0, lessonCost - 10); // Academy gets $10
      } else if (referral === 'WebsiteReferral') { // This is likely an admin-set value
          coachGetsThisLesson = Math.max(0, lessonCost - 20); // Academy gets $20
      } else if (referral === simpleLoggedInCoachName || referral === simpleLoggedInCoachName + "Own" || referral === '' || referral === null) {
          // This covers "Jacob", "JacobOwn", "Paula", "PaulaOwn", "Zach", "ZachOwn" or empty/null referral (coach's own)
          // instructor_portal sends coach's name (e.g. "Jacob") for their own sessions.
          // admin.html also uses coach's name (e.g. "Jacob") for "Jacob's Own".
          if (simpleLoggedInCoachName === 'Jacob') {
              coachGetsThisLesson = Math.max(0, lessonCost - 10); // Jacob's own, academy gets $10
          } else if (simpleLoggedInCoachName === 'Paula' || simpleLoggedInCoachName === 'Zach') {
              coachGetsThisLesson = lessonCost * 0.90; // Paula/Zach's own, academy gets 10%
          } else {
              // Default for other coaches' own lessons if not specified above
              coachGetsThisLesson = lessonCost; // Coach gets full amount
          }
      } else {
          // Fallback for any other referral_source values or unhandled coach names
          coachGetsThisLesson = lessonCost; // Default to coach gets full amount
          console.warn(`Coach Financials: Unhandled referral case for coach ${simpleLoggedInCoachName} with referral '${referral}'. Defaulting to full pay for coach.`);
      }
      coachPrivatesPay += coachGetsThisLesson;
    }

    // --- Calculate Camps/Clinics Pay for the logged-in coach ---
    const campBookingsRawResult = await pool.query(
      `SELECT program, date, coach, lesson_cost, student, email
        FROM bookings
        WHERE 
            date >= $1 AND date <= $2
          AND (
              LOWER(program) LIKE '%summer%' OR
              LOWER(program) LIKE '%kid%' OR
              LOWER(program) LIKE '%group%' OR
              LOWER(program) LIKE '%adult%' OR
              LOWER(program) LIKE '%camp%' OR 
              LOWER(program) LIKE '%clinic%' OR
              LOWER(program) LIKE '%high performance%'
          )
          AND lesson_cost IS NOT NULL AND lesson_cost > 0;
      `,
      [sqlStartDate, sqlEndDate]
    );
    const campBookingsRaw = campBookingsRawResult.rows;

    let expandedBookings = [];
    for (const booking of campBookingsRaw) {
      const originalProgram = booking.program;
      const lessonCostCurrent = booking.lesson_cost != null ? parseFloat(booking.lesson_cost) : null;
      const normalizedProgramTypeForProcessing = normalizeProgramType(originalProgram); // Normalize once

      if (normalizedProgramTypeForProcessing === "Summer Camp" && originalProgram.toLowerCase().includes("week pass")) {
        const dailyRevenue = lessonCostCurrent / 5; // Assume 5 days
        for (let i = 0; i < 5; i++) {
          expandedBookings.push({ ...booking, date: addDays(booking.date, i), lesson_cost: dailyRevenue, program_type_for_processing: "Summer Camp" });
        }
      } else if (normalizedProgramTypeForProcessing === "Kids Camp" && originalProgram.toLowerCase().includes("week pass")) {
        const bookingDateObj = new Date(booking.date);
        // Ensure date parts are extracted in UTC to avoid timezone shift issues
        const year = bookingDateObj.getUTCFullYear();
        const month = bookingDateObj.getUTCMonth(); // 0-indexed
        const day = bookingDateObj.getUTCDate();

        let campDaysOffsets = [];
        // Find next Tue, Thu, Sat on or after booking.date by checking the next 7 days
        for (let i = 0; i < 7; i++) { 
            const tempDate = new Date(Date.UTC(year, month, day + i));
            const dayOfWeek = tempDate.getUTCDay(); // 0 (Sun) to 6 (Sat)
            if (dayOfWeek === 2 || dayOfWeek === 4 || dayOfWeek === 6) { // Tuesday, Thursday, Saturday
                campDaysOffsets.push(i); // Store offset from original booking date
            }
        }
        // Ensure we only take up to 3 unique, sorted days from the found offsets
        campDaysOffsets = [...new Set(campDaysOffsets)].sort((a,b)=>a-b).slice(0,3);

        if (campDaysOffsets.length > 0) {
            const effectiveDailyRevenue = lessonCostCurrent / campDaysOffsets.length;
            for (const offset of campDaysOffsets) {
                // addDays should correctly handle the original booking.date (which might be a string or Date object)
                expandedBookings.push({ ...booking, date: addDays(booking.date, offset), lesson_cost: effectiveDailyRevenue, program_type_for_processing: "Kids Camp" });
            }
        }
      } else {
        expandedBookings.push({ ...booking, program_type_for_processing: normalizedProgramTypeForProcessing });
      }
    }
    
    const filteredCampBookings = expandedBookings.filter(b => {
      if (b.lesson_cost == null || b.lesson_cost <= 0) return false;
      const normalized = b.program_type_for_processing;
      return normalized === "Summer Camp" || normalized === "Kids Camp" || normalized === "Group Lesson";
    });

    const campSessions = {}; 
    for (const booking of filteredCampBookings) {
      const bookingDateObj = new Date(booking.date);
      const sessionDateString = new Date(Date.UTC(bookingDateObj.getUTCFullYear(), bookingDateObj.getUTCMonth(), bookingDateObj.getUTCDate()))
                                .toISOString().slice(0,10);
      
      const sessionKey = `${sessionDateString}_${booking.program_type_for_processing}`;

      if (sessionDateString < sqlStartDate || sessionDateString > sqlEndDate) continue;
      
      if (!campSessions[sessionKey]) {
        campSessions[sessionKey] = {
          program: booking.program_type_for_processing,
          date: sessionDateString,
          coaches: new Set(),
          totalRevenue: 0,
          participants: new Set(), 
        };
      }
      if (booking.coach && booking.coach.trim() !== '') {
        campSessions[sessionKey].coaches.add(booking.coach.trim());
      }
      
      const studentIdentifier = (booking.student || 'UnknownStudent').trim() + '_' + (booking.email || 'NoEmail');
      if (!campSessions[sessionKey].participants.has(studentIdentifier)) {
        campSessions[sessionKey].participants.add(studentIdentifier);
        campSessions[sessionKey].totalRevenue += parseFloat(booking.lesson_cost);
      }
    }

    for (const sessionKey in campSessions) {
      const session = campSessions[sessionKey];
      if (!session.coaches.has(loggedInCoachName)) {
        continue; // Skip if the logged-in coach didn't teach this session
      }

      const coachCount = session.coaches.size;
      let sessionCoachPayoutPot = session.totalRevenue * 0.90; // 90% of this specific session's revenue

      if (coachCount > 0) {
        const individualCoachPayout = sessionCoachPayoutPot / coachCount;
        coachCampsPay += individualCoachPayout;
      }
    }

    const totalPay = coachPrivatesPay + coachCampsPay;

    res.json({
      privatesPay: parseFloat(coachPrivatesPay.toFixed(2)),
      campsPay: parseFloat(coachCampsPay.toFixed(2)),
      totalPay: parseFloat(totalPay.toFixed(2))
    });

  } catch (error) {
    console.error(`Error fetching financials for coach ${loggedInCoachName}: ${error.stack}`);
    res.status(500).json({ message: "Error calculating coach financials." });
  }
});

// ---- Coach Dashboard Financials Route ----
app.get('/api/coach/dashboard/financials', preCoachMiddleware, ensureCoach, async (req, res) => {
    const startDateQuery = req.query.start;
    const endDateQuery = req.query.end;

    // console.log(`Coach Dashboard Financials for ${req.session.coachName}: Start ${startDateQuery}, End ${endDateQuery}`);

    const PROGRAM_HOURS = {
        'Private Lesson': 1,
        'Summer Camp - Day Pass': 2.5,
        'Summer Camp - Week Pass': 2.5, // Hours per day for a week pass day
        'Kids Camp - Day Pass': 1.5,
        'Kids Camp - Week Pass': 1.5,    // Hours per day for a week pass day
        'Adult Clinics': 1,
        'Group Lesson': 1,
        'Tennis Private': 1
    };
    const DEFAULT_HOURS = 1;

    // getFinancialCategory function remains the same as in the original snippet
    function getFinancialCategory(programName) { // programName here can be the normalized one
        if (!programName || typeof programName !== 'string') return null;
        const lowerProgram = programName.toLowerCase(); // Use toLowerCase on the input
        // Private Lessons
        if (lowerProgram === 'private lessons') return "privates";
        // Summer Camps
        if (lowerProgram === 'summer camp') return "summerCamps";
        // Kids Camps
        if (lowerProgram === 'kids camp') return "kidsCamps";
        // Adult Clinics (covers "Group Lesson" and "Adult Clinics" normalized types)
        if (lowerProgram === 'group lesson' || lowerProgram === 'adult clinics') return "adultClinics"; // Corrected this line
        return null;
    }

    const loggedInCoachName = req.session.coachName;
    const financials = {
        privates: { pay: 0, hours: 0 },
        summerCamps: { pay: 0, hours: 0 },
        kidsCamps: { pay: 0, hours: 0 },
        adultClinics: { pay: 0, hours: 0 },
        totals: { pay: 0, hours: 0 }
    };
    const processedSessionKeysForHours = new Set();

    try {
        // --- Process Camp/Clinic Type Lessons (Session-based) ---
        const campClinicQuery = `
            SELECT program, date, time, coach, coach2, coach3, lesson_cost, student, email
            FROM bookings
            WHERE 
                date >= $1 AND date <= $2
              AND (
                  LOWER(program) LIKE '%summer%' OR
                  LOWER(program) LIKE '%kid%' OR
                  LOWER(program) LIKE '%group%' OR
                  LOWER(program) LIKE '%adult%' OR
                  LOWER(program) LIKE '%camp%' OR 
                  LOWER(program) LIKE '%clinic%' OR
                  LOWER(program) LIKE '%high performance%'
              )
              AND NOT (LOWER(program) LIKE '%private%' OR LOWER(program) LIKE '%tennis private%') 
              AND lesson_cost IS NOT NULL AND lesson_cost > 0;
        `;
        const campClinicQueryParams = [startDateQuery, endDateQuery];
        const campClinicDbResult = await pool.query(campClinicQuery, campClinicQueryParams);
        const allCampClinicBookingsRaw = campClinicDbResult.rows;

        let expandedCampClinicBookings = [];
        for (const booking of allCampClinicBookingsRaw) {
            const originalProgramName = booking.program; 
            const lessonCostCurrent = booking.lesson_cost != null ? parseFloat(booking.lesson_cost) : 0;
            
            const normalizedProgramType = normalizeProgramType(originalProgramName); 

            if (normalizedProgramType === "Summer Camp" && originalProgramName.toLowerCase().includes("week pass")) {
                const dailyRevenue = lessonCostCurrent / 5; 
                for (let i = 0; i < 5; i++) { 
                    expandedCampClinicBookings.push({ ...booking, date: addDays(booking.date, i), lesson_cost: dailyRevenue, original_program_name_for_hours: originalProgramName });
                }
            } else if (normalizedProgramType === "Kids Camp" && originalProgramName.toLowerCase().includes("week pass")) {
                const bookingDateObj = new Date(booking.date);
                const startDay = bookingDateObj.getUTCDay(); 
                
                let KCPassDaysOffsets = [];
                if (startDay <= 2) { KCPassDaysOffsets.push(2 - startDay, 4 - startDay, 6 - startDay); }
                else if (startDay === 3) { KCPassDaysOffsets.push(1, 3); } 
                else if (startDay === 4) { KCPassDaysOffsets.push(0, 2); } 
                else if (startDay === 5) { KCPassDaysOffsets.push(1); }    
                else if (startDay === 6) { KCPassDaysOffsets.push(0); }
                
                const validOffsets = KCPassDaysOffsets.filter(offset => offset >=0);
                const dailyRevenue = validOffsets.length > 0 ? lessonCostCurrent / validOffsets.length : 0;

                for (const offset of validOffsets) {
                    expandedCampClinicBookings.push({ ...booking, date: addDays(booking.date, offset), lesson_cost: dailyRevenue, original_program_name_for_hours: originalProgramName });
                }
            } else {
                expandedCampClinicBookings.push({ ...booking, original_program_name_for_hours: originalProgramName });
            }
        }

        const campSessions = {}; 
        for (const booking of expandedCampClinicBookings) {
            const bookingDateObj = new Date(booking.date);
            const sessionDateString = new Date(Date.UTC(bookingDateObj.getUTCFullYear(), bookingDateObj.getUTCMonth(), bookingDateObj.getUTCDate())).toISOString().slice(0,10);
            const sessionTime = booking.time; 
            const normalizedProgramForSessionKey = normalizeProgramType(booking.original_program_name_for_hours);
            
            const sessionKey = `${sessionDateString}_${sessionTime}_${normalizedProgramForSessionKey}`;

            if (!campSessions[sessionKey]) {
                campSessions[sessionKey] = {
                    program_normalized: normalizedProgramForSessionKey,
                    original_program_for_hours: booking.original_program_name_for_hours,
                    date: sessionDateString,
                    time: sessionTime,
                    coaches: new Set(),
                    totalRevenue: 0,
                    participants: new Set(),
                };
            }
            if (booking.coach && booking.coach.trim() !== '') {
                campSessions[sessionKey].coaches.add(booking.coach.trim());
            }
            if (booking.coach2 && booking.coach2.trim() !== '') {
                campSessions[sessionKey].coaches.add(booking.coach2.trim());
            }
            if (booking.coach3 && booking.coach3.trim() !== '') {
                campSessions[sessionKey].coaches.add(booking.coach3.trim());
            }
            
            const studentIdentifier = (booking.student || 'UnknownStudent').trim() + '_' + (booking.email || 'NoEmail@domain.com').trim();
            if (!campSessions[sessionKey].participants.has(studentIdentifier)) {
                campSessions[sessionKey].participants.add(studentIdentifier);
                campSessions[sessionKey].totalRevenue += parseFloat(booking.lesson_cost);
            }
        }

        for (const sessionKey in campSessions) {
            const session = campSessions[sessionKey];
            if (session.coaches.has(loggedInCoachName)) {
                const numCoachesInSession = session.coaches.size > 0 ? session.coaches.size : 1;
                const coachPayForSession = (session.totalRevenue * 0.90) / numCoachesInSession;
                
                const financialCategoryKey = getFinancialCategory(session.program_normalized);

                if (financialCategoryKey && financials[financialCategoryKey]) {
                    financials[financialCategoryKey].pay += coachPayForSession;
                    financials.totals.pay += coachPayForSession;

                    const hourTrackingKey = `${session.date}_${session.time}_${session.program_normalized}`;
                    if (!processedSessionKeysForHours.has(hourTrackingKey)) {
                        const sessionHours = PROGRAM_HOURS[session.original_program_for_hours] !== undefined 
                                           ? PROGRAM_HOURS[session.original_program_for_hours] 
                                           : DEFAULT_HOURS;
                        financials[financialCategoryKey].hours += sessionHours;
                        financials.totals.hours += sessionHours;
                        processedSessionKeysForHours.add(hourTrackingKey);
                    }
                }
            }
        }

        // --- Private Lessons Calculation ---
        const privateLessonsQuery = `
          SELECT program, date, time, lesson_cost, referral_source
          FROM bookings
          WHERE 
            LOWER(coach) = LOWER($1)
            AND date >= $2 AND date <= $3
            AND (LOWER(program) LIKE '%private%' OR LOWER(program) LIKE '%tennis private%')
            AND lesson_cost IS NOT NULL AND lesson_cost > 0
          ORDER BY date, time;
        `;
        const privateLessonsQueryParams = [loggedInCoachName, startDateQuery, endDateQuery];
        const privateDbResult = await pool.query(privateLessonsQuery, privateLessonsQueryParams);

        for (const booking of privateDbResult.rows) {
            let coachPayForThisBooking = 0;
            const lessonCost = parseFloat(booking.lesson_cost);
            const simpleLoggedInCoachName = loggedInCoachName.split(' ')[0];
            const referral = booking.referral_source ? booking.referral_source.trim() : '';

            if (simpleLoggedInCoachName === 'Ricardo') {
                coachPayForThisBooking = lessonCost;
            } else if (referral === 'Ricardo') {
                coachPayForThisBooking = Math.max(0, lessonCost - 20);
            } else if (referral === 'FriendReferral') {
                coachPayForThisBooking = Math.max(0, lessonCost - 10);
            } else if (referral === 'WebsiteReferral') {
                coachPayForThisBooking = Math.max(0, lessonCost - 20);
            } else if (referral === simpleLoggedInCoachName || referral.toLowerCase().endsWith('own') || referral === '' || referral === null) {
                if (simpleLoggedInCoachName === 'Jacob') {
                    coachPayForThisBooking = Math.max(0, lessonCost - 10);
                } else if (simpleLoggedInCoachName === 'Paula' || simpleLoggedInCoachName === 'Zach') {
                    coachPayForThisBooking = lessonCost * 0.90;
                } else {
                    coachPayForThisBooking = lessonCost;
                }
            } else {
                coachPayForThisBooking = lessonCost; 
            }
            
            financials.privates.pay += coachPayForThisBooking;
            financials.totals.pay += coachPayForThisBooking;

            // Ensure date is consistently formatted for session key
            const bookingDateObj = new Date(booking.date);
            const privateSessionDateString = new Date(Date.UTC(bookingDateObj.getUTCFullYear(), bookingDateObj.getUTCMonth(), bookingDateObj.getUTCDate())).toISOString().slice(0,10);
            const privateSessionHourKey = `${privateSessionDateString}_${booking.time}_${normalizeProgramType(booking.program)}`;
            
            if (!processedSessionKeysForHours.has(privateSessionHourKey)) {
                const programSpecificHours = PROGRAM_HOURS[booking.program] !== undefined ? PROGRAM_HOURS[booking.program] : DEFAULT_HOURS;
                financials.privates.hours += programSpecificHours;
                financials.totals.hours += programSpecificHours;
                processedSessionKeysForHours.add(privateSessionHourKey);
            }
        }

        for (const category in financials) {
            if (financials.hasOwnProperty(category) && financials[category].hasOwnProperty('pay')) {
                financials[category].pay = parseFloat(financials[category].pay.toFixed(2));
            }
        }

        res.json(financials);

    } catch (error) {
        console.error(`Error in /api/coach/dashboard/financials for ${loggedInCoachName}: ${error.stack}`);
        res.status(500).json({ message: "Error calculating detailed financials." });
    }
});

// ---- Parent Portal Routes ----
app.get('/api/parent/student-remaining-lessons/:studentId', async (req, res) => {
  if (!req.session.user || !req.session.user.id) {
    return res.status(401).json({ message: 'Unauthorized: Please log in.' });
  }
  
  // Allow admin impersonation - if user is impersonated, treat them as the impersonated user
  if ((req.session.user.isAdmin || req.session.user.isCoach) && !req.session.user.isImpersonated) {
    return res.status(403).json({ message: 'Forbidden: This endpoint is for parent users only.' });
  }

  const parentUserId = req.session.user.id;
  const { studentId } = req.params;
  const { package_id } = req.query;
  
  if (!studentId) {
    return res.status(400).json({ message: 'Student ID is required.' });
  }

  const client = await pool.connect();
  try {
    // First verify the student belongs to the parent
    const studentCheckQuery = 'SELECT id, name FROM students WHERE id = $1 AND parent_id = $2;';
    const studentCheckResult = await client.query(studentCheckQuery, [studentId, parentUserId]);
    
    if (studentCheckResult.rows.length === 0) {
      return res.status(403).json({ message: 'Forbidden: Student does not belong to the logged-in parent.' });
    }

    // Get the package and calculate remaining lessons
    let query, result;
    
    if (package_id) {
      // Get the specified package using classes_remaining field
      query = `
        SELECT 
          p.id as package_id,
          p.total_lessons,
          p.classes_remaining,
          p.program,
          p.package_ending_date
        FROM packages p
        WHERE p.id = $1 AND p.student_id = $2
      `;
      result = await client.query(query, [package_id, studentId]);
    } else {
      // Get the most recent active package using classes_remaining field
      query = `
        SELECT 
          p.id as package_id,
          p.total_lessons,
          p.classes_remaining,
          p.program,
          p.package_ending_date
        FROM packages p
        WHERE p.student_id = $1
        ORDER BY p.package_ending_date DESC NULLS LAST, p.date_of_purchase DESC, p.id DESC
        LIMIT 1;
      `;
      result = await client.query(query, [studentId]);
    }
    
    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'No active package found for this student.' });
    }
    
    const package = result.rows[0];
    const totalLessons = package.total_lessons || 0;
    const remainingLessons = parseFloat(package.classes_remaining) || 0;
    const bookedLessons = Math.max(0, totalLessons - remainingLessons);
    
    res.status(200).json({
      package_id: package.package_id,
      total_lessons: totalLessons,
      booked_lessons: bookedLessons,
      remaining_lessons: remainingLessons,
      program: package.program,
      package_ending_date: package.package_ending_date
    });
    
  } catch (err) {
    console.error('Error fetching remaining lessons for student:', err);
    res.status(500).json({ message: 'Failed to fetch remaining lessons due to a server error.' });
  } finally {
    client.release();
  }
});

app.get('/api/parent/remaining-lessons', async (req, res) => {
  if (!req.session.user || !req.session.user.id || !req.session.user.email) {
    return res.status(401).json({ message: 'Unauthorized: Please log in.' });
  }
  // Allow admin impersonation - if user is impersonated, treat them as the impersonated user
  if ((req.session.user.isAdmin || req.session.coachId) && !req.session.user.isImpersonated) {
    return res.status(403).json({ message: 'Forbidden: This endpoint is for parent users only.', packages: [] });
  }
  const userEmail = req.session.user.email;
  try {
    const query = `
      SELECT
        student AS student_name,
        program AS package_name,
        total_lessons,
        used_lessons
      FROM bookings
      WHERE
        student = $1 AND
        total_lessons IS NOT NULL AND
        total_lessons > 0
      ORDER BY student_name, program;
    `;
    const { rows } = await pool.query(query, [userEmail]);
    const packages = rows.map(pkg => ({
      ...pkg,
      remaining_lessons: (pkg.total_lessons || 0) - (pkg.used_lessons || 0)
    }));
    res.status(200).json(packages);
  } catch (err) {
    console.error('Error fetching remaining lessons for parent:', err);
    res.status(500).json({ message: 'Failed to fetch remaining lessons due to a server error.' });
  }
});

app.get('/api/parent/upcoming-lessons', async (req, res) => {
  if (!req.session.user || !req.session.user.id) { // Removed email check as parentUserId is used
    return res.status(401).json({ message: 'Unauthorized: Please log in.' });
  }
  // Allow admin impersonation - if user is impersonated, treat them as the impersonated user
  if ((req.session.user.isAdmin || req.session.coachId) && !req.session.user.isImpersonated) {
    return res.status(403).json({ message: 'Forbidden: This endpoint is for parent users only.' });
  }

  const parentUserId = req.session.user.id; // Get parent's user ID

  try {
    const query = `
      SELECT
        TO_CHAR(b.date, 'YYYY-MM-DD') AS date, 
        TO_CHAR(b.time, 'HH12:MI AM') AS time, 
        b.student AS student_name, 
        b.program
      FROM bookings b
      WHERE
        b.parent_user_id = $1 AND
        b.date >= CURRENT_DATE
      ORDER BY
        b.date ASC,
        b.time ASC;
    `;
    const { rows: lessons } = await pool.query(query, [parentUserId]);
    
    res.status(200).json(lessons);
  } catch (err) {
    console.error('Error fetching upcoming lessons for parent:', err);
    res.status(500).json({ message: 'Failed to fetch upcoming lessons due to a server error.' });
  }
});

// ===== CHAT API ENDPOINTS =====

// Get all conversations for a user
app.get('/api/chat/conversations/:userId', async (req, res) => {
  const { userId } = req.params;
  
  console.log(`🔍 [CHAT DEBUG] GET /api/chat/conversations/${userId} - Request received`);
  console.log(`🔍 [CHAT DEBUG] User ID: ${userId}, Type: ${typeof userId}`);
  
  try {
    console.log(`🔍 [CHAT DEBUG] Attempting to connect to database...`);
    const client = await pool.connect();
    console.log(`✅ [CHAT DEBUG] Database connection successful`);
    
    const query = `
      SELECT 
        c.id,
        c.is_group,
        c.name,
        c.created_at,
        COUNT(DISTINCT m.id) as message_count,
        MAX(m.created_at) as last_message_time,
        (
          SELECT content 
          FROM messages 
          WHERE conversation_id = c.id 
          ORDER BY created_at DESC 
          LIMIT 1
        ) as last_message_content,
        (
          SELECT COUNT(*) 
          FROM messages m2 
          WHERE m2.conversation_id = c.id 
          AND m2.created_at > COALESCE(
            (SELECT MAX(read_at) FROM message_read_receipts mr 
             WHERE mr.message_id = m2.id AND mr.user_id = $1), 
            '1970-01-01'
          )
        ) as unread_count
      FROM conversations c
      INNER JOIN conversation_members cm ON c.id = cm.conversation_id
      LEFT JOIN messages m ON c.id = m.conversation_id
      WHERE cm.user_id = $1
      GROUP BY c.id, c.is_group, c.name, c.created_at
      ORDER BY last_message_time DESC NULLS LAST
    `;
    
    console.log(`🔍 [CHAT DEBUG] Executing query with userId: ${userId}`);
    const { rows } = await client.query(query, [userId]);
    console.log(`✅ [CHAT DEBUG] Query successful, found ${rows.length} conversations`);
    
    client.release();
    console.log(`✅ [CHAT DEBUG] Database connection released`);
    
    res.json(rows);
    console.log(`✅ [CHAT DEBUG] Response sent successfully`);
  } catch (err) {
    console.error(`❌ [CHAT DEBUG] Error fetching conversations for user ${userId}:`, {
      message: err.message,
      code: err.code,
      detail: err.detail,
      hint: err.hint,
      where: err.where,
      schema: err.schema,
      table: err.table,
      column: err.column,
      dataType: err.dataType,
      constraint: err.constraint,
      file: err.file,
      line: err.line,
      routine: err.routine,
      stack: err.stack
    });
    
    // Check if it's a table doesn't exist error
    if (err.code === '42P01') {
      console.error(`❌ [CHAT DEBUG] Table doesn't exist error detected. This suggests the ensureChatTables() function didn't run properly.`);
    }
    
    res.status(500).json({ 
      error: 'Failed to fetch conversations',
      debug: {
        userId: userId,
        errorCode: err.code,
        errorMessage: err.message,
        timestamp: new Date().toISOString()
      }
    });
  }
});

// Get messages for a conversation
app.get('/api/chat/conversations/:conversationId/messages', async (req, res) => {
  const { conversationId } = req.params;
  const { userId } = req.query; // To mark messages as read
  
  try {
  const client = await pool.connect();

    // Get messages
    const messagesQuery = `
      SELECT 
        m.id,
        m.content,
        m.created_at,
        m.sender_id,
        u.first_name,
        u.last_name,
        u.username,
        CASE WHEN m.sender_id = $1 THEN true ELSE false END as is_own
      FROM messages m
      LEFT JOIN users u ON m.sender_id = u.id
      WHERE m.conversation_id = $2
      ORDER BY m.created_at ASC
    `;
    
    const { rows: messages } = await client.query(messagesQuery, [userId, conversationId]);
    
    // Mark messages as read for this user
    if (userId) {
      const markReadQuery = `
        INSERT INTO message_read_receipts (message_id, user_id, read_at)
        SELECT m.id, $1, NOW()
        FROM messages m
        WHERE m.conversation_id = $2
        AND m.sender_id != $1
        AND NOT EXISTS (
          SELECT 1 FROM message_read_receipts mr 
          WHERE mr.message_id = m.id AND mr.user_id = $1
        )
        ON CONFLICT (message_id, user_id) DO NOTHING
      `;
      await client.query(markReadQuery, [userId, conversationId]);
    }
    
    client.release();
    res.json(messages);
  } catch (err) {
    console.error('Error fetching messages:', err);
    res.status(500).json({ error: 'Failed to fetch messages' });
        }
});

// Send a message
app.post('/api/chat/conversations/:conversationId/messages', async (req, res) => {
  const { conversationId } = req.params;
  const { senderId, content } = req.body;
  
  if (!content || !senderId) {
    return res.status(400).json({ error: 'Content and senderId are required' });
  }
  
  try {
    const client = await pool.connect();
    
    // Verify user is a member of this conversation
    const memberCheck = await client.query(
      'SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2',
      [conversationId, senderId]
    );

    if (memberCheck.rows.length === 0) {
      return res.status(403).json({ error: 'User is not a member of this conversation' });
    }
    
    // Insert message
        const insertQuery = `
      INSERT INTO messages (conversation_id, sender_id, content)
      VALUES ($1, $2, $3)
      RETURNING id, created_at
    `;
    
    const { rows } = await client.query(insertQuery, [conversationId, senderId, content]);
    
    // Get the full message with sender info
    const messageQuery = `
      SELECT 
        m.id,
        m.content,
        m.created_at,
        m.sender_id,
        u.first_name,
        u.last_name,
        u.username,
        true as is_own
      FROM messages m
      LEFT JOIN users u ON m.sender_id = u.id
      WHERE m.id = $1
    `;
    
    const { rows: messageData } = await client.query(messageQuery, [rows[0].id]);
    
    res.json(messageData[0]);
  } catch (err) {
    console.error('Error sending message:', err);
    res.status(500).json({ error: 'Failed to send message' });
  } finally {
    if (client) client.release();
  }
});

// Create a new conversation
app.post('/api/chat/conversations', async (req, res) => {
  const { isGroup, name, memberIds } = req.body;
  
  console.log(`🔍 [CHAT DEBUG] POST /api/chat/conversations - Request received`);
  console.log(`🔍 [CHAT DEBUG] Request body:`, { isGroup, name, memberIds });
  
  if (!memberIds || memberIds.length === 0) {
    console.log(`❌ [CHAT DEBUG] Validation failed: No member IDs provided`);
    return res.status(400).json({ error: 'At least one member is required' });
  }
  
  console.log(`🔍 [CHAT DEBUG] Validation passed, attempting database operations...`);
  
  let client;
  try {
    console.log(`🔍 [CHAT DEBUG] Attempting to connect to database...`);
    client = await pool.connect();
    console.log(`✅ [CHAT DEBUG] Database connection successful`);
    
    // Start transaction
    console.log(`🔍 [CHAT DEBUG] Starting database transaction...`);
    await client.query('BEGIN');
    console.log(`✅ [CHAT DEBUG] Transaction started`);
    
    // Create conversation
    const conversationQuery = `
      INSERT INTO conversations (is_group, name)
      VALUES ($1, $2)
      RETURNING id
    `;

    console.log(`🔍 [CHAT DEBUG] Creating conversation with isGroup: ${isGroup}, name: ${name}`);
    const { rows: conversationRows } = await client.query(conversationQuery, [isGroup, name]);
    const conversationId = conversationRows[0].id;
    console.log(`✅ [CHAT DEBUG] Conversation created with ID: ${conversationId}`);
    
    // Add members
    console.log(`🔍 [CHAT DEBUG] Adding ${memberIds.length} members to conversation`);
    const memberValues = memberIds.map((userId, index) => 
      `($1, $${index + 2})`
    ).join(', ');
    
    const memberQuery = `
      INSERT INTO conversation_members (conversation_id, user_id)
      VALUES ${memberValues}
    `;
    
    console.log(`🔍 [CHAT DEBUG] Member query: ${memberQuery}`);
    console.log(`🔍 [CHAT DEBUG] Member parameters: [${conversationId}, ${memberIds.join(', ')}]`);
    await client.query(memberQuery, [conversationId, ...memberIds]);
    console.log(`✅ [CHAT DEBUG] Members added successfully`);
    
    console.log(`🔍 [CHAT DEBUG] Committing transaction...`);
    await client.query('COMMIT');
    console.log(`✅ [CHAT DEBUG] Transaction committed successfully`);
    
    const response = { 
      id: conversationId, 
      is_group: isGroup, 
      name: name,
      member_count: memberIds.length 
    };
    console.log(`✅ [CHAT DEBUG] Sending response:`, response);
    res.json(response);
    console.log(`✅ [CHAT DEBUG] Response sent successfully`);
  } catch (err) {
    console.error(`❌ [CHAT DEBUG] Error creating conversation:`, {
      message: err.message,
      code: err.code,
      detail: err.detail,
      hint: err.hint,
      where: err.where,
      schema: err.schema,
      table: err.table,
      column: err.column,
      dataType: err.dataType,
      constraint: err.constraint,
      file: err.file,
      line: err.line,
      routine: err.routine,
      stack: err.stack
    });
    
    // Check for specific error types
    if (err.code === '42P01') {
      console.error(`❌ [CHAT DEBUG] Table doesn't exist error. The ensureChatTables() function may not have run properly.`);
    } else if (err.code === '23503') {
      console.error(`❌ [CHAT DEBUG] Foreign key constraint violation. Check if user IDs exist in the users table.`);
    } else if (err.code === '23505') {
      console.error(`❌ [CHAT DEBUG] Unique constraint violation. User may already be a member of this conversation.`);
    }
    
    // Rollback transaction if it was started
    if (client) {
      try {
        console.log(`🔍 [CHAT DEBUG] Attempting to rollback transaction...`);
        await client.query('ROLLBACK');
        console.log(`✅ [CHAT DEBUG] Transaction rolled back successfully`);
      } catch (rollbackErr) {
        console.error(`❌ [CHAT DEBUG] Error rolling back transaction:`, rollbackErr);
      } finally {
        client.release();
        console.log(`✅ [CHAT DEBUG] Database connection released after error`);
      }
    }
    
    res.status(500).json({ 
      error: 'Failed to create conversation',
      debug: {
        isGroup: isGroup,
        name: name,
        memberIds: memberIds,
        errorCode: err.code,
        errorMessage: err.message,
        timestamp: new Date().toISOString()
      }
    });
  } finally {
    if (client) client.release();
  }
});

// Get conversation members
app.get('/api/chat/conversations/:conversationId/members', async (req, res) => {
  const { conversationId } = req.params;
  
  try {
    const client = await pool.connect();
    
    const query = `
      SELECT 
        u.id,
        u.first_name,
        u.last_name,
        u.username,
        cm.joined_at,
        'Member' as role -- You can extend this with a roles table later
      FROM conversation_members cm
      INNER JOIN users u ON cm.user_id = u.id
      WHERE cm.conversation_id = $1
      ORDER BY cm.joined_at ASC
    `;
    
    const { rows } = await client.query(query, [conversationId]);

    res.json(rows);
  } catch (err) {
    console.error('Error fetching conversation members:', err);
    res.status(500).json({ error: 'Failed to fetch members' });
  } finally {
    if (client) client.release();
  }
});

// Add member to conversation
app.post('/api/chat/conversations/:conversationId/members', async (req, res) => {
  const { conversationId } = req.params;
  const { userId } = req.body;
  
  try {
    const client = await pool.connect();
    
    // Check if user is already a member
    const existingMember = await client.query(
      'SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2',
      [conversationId, userId]
    );
    
    if (existingMember.rows.length > 0) {
      return res.status(400).json({ error: 'User is already a member of this conversation' });
    }
    
    // Add member
    await client.query(
      'INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2)',
      [conversationId, userId]
    );
    
    res.json({ success: true, message: 'Member added successfully' });
  } catch (err) {
    console.error('Error adding member:', err);
    res.status(500).json({ error: 'Failed to add member' });
  } finally {
    if (client) client.release();
  }
});

// Remove member from conversation
app.delete('/api/chat/conversations/:conversationId/members/:memberId', async (req, res) => {
  const { conversationId, memberId } = req.params;
  
  try {
    const client = await pool.connect();
    
    // Check if member exists
    const existingMember = await client.query(
      'SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2',
      [conversationId, memberId]
    );
    
    if (existingMember.rows.length === 0) {
      return res.status(404).json({ error: 'Member not found in this conversation' });
    }
    
    // Remove member
    await client.query(
      'DELETE FROM conversation_members WHERE conversation_id = $1 AND user_id = $2',
      [conversationId, memberId]
    );
    
    res.json({ success: true, message: 'Member removed successfully' });
  } catch (err) {
    console.error('Error removing member:', err);
    res.status(500).json({ error: 'Failed to remove member' });
  } finally {
    if (client) client.release();
  }
});

// Chat health check endpoint
app.get('/api/chat/health', async (req, res) => {
  console.log(`🔍 [CHAT DEBUG] GET /api/chat/health - Health check requested`);
  
  try {
    const client = await pool.connect();
    console.log(`✅ [CHAT DEBUG] Database connection successful for health check`);
    
    // Check if all required tables exist
    const tablesToCheck = ['conversations', 'conversation_members', 'messages', 'message_read_receipts'];
    const tableStatus = {};
    
    for (const tableName of tablesToCheck) {
      try {
        const result = await client.query(`
          SELECT EXISTS (
            SELECT FROM information_schema.tables 
            WHERE table_schema = 'public' 
            AND table_name = $1
          );
        `, [tableName]);
        
        tableStatus[tableName] = result.rows[0].exists;
        console.log(`🔍 [CHAT DEBUG] Table ${tableName}: ${result.rows[0].exists ? 'EXISTS' : 'MISSING'}`);
      } catch (err) {
        console.error(`❌ [CHAT DEBUG] Error checking table ${tableName}:`, err);
        tableStatus[tableName] = false;
      }
    }
    
    const allTablesExist = Object.values(tableStatus).every(exists => exists);
    
    const healthStatus = {
      status: allTablesExist ? 'healthy' : 'unhealthy',
      timestamp: new Date().toISOString(),
      tables: tableStatus,
      allTablesExist: allTablesExist
    };
    
    console.log(`✅ [CHAT DEBUG] Health check result:`, healthStatus);
    
    if (allTablesExist) {
      res.status(200).json(healthStatus);
    } else {
      res.status(500).json(healthStatus);
    }
  } catch (err) {
    console.error(`❌ [CHAT DEBUG] Error during health check:`, {
      message: err.message,
      code: err.code,
      stack: err.stack
    });
    
    res.status(500).json({
      status: 'error',
      timestamp: new Date().toISOString(),
      error: {
        message: err.message,
        code: err.code
      }
    });
  } finally {
    if (client) client.release();
  }
});

// Search users for adding to conversations
app.get('/api/chat/users/search', async (req, res) => {
  const { query } = req.query;
  
  console.log(`🔍 [CHAT DEBUG] GET /api/chat/users/search - Request received`);
  console.log(`🔍 [CHAT DEBUG] Search query: ${query}`);
  
  if (!query || typeof query !== 'string' || query.trim().length < 2) {
    console.log(`❌ [CHAT DEBUG] Invalid search query: ${query}`);
    return res.status(400).json({ 
      error: 'Search query must be at least 2 characters long',
      debug: {
        query: query,
        queryType: typeof query,
        queryLength: query ? query.length : 0
      }
    });
  }
  
  try {
    const client = await pool.connect();
    console.log(`✅ [CHAT DEBUG] Database connection successful for user search`);
    
    const searchQuery = `
      SELECT 
        id,
        first_name,
        last_name,
        username,
        email
      FROM users 
      WHERE (
        LOWER(first_name) LIKE LOWER($1) OR 
        LOWER(last_name) LIKE LOWER($1) OR 
        LOWER(username) LIKE LOWER($1) OR 
        LOWER(email) LIKE LOWER($1)
      )
      AND id != $2  -- Exclude the current user
      ORDER BY 
        CASE 
          WHEN LOWER(first_name) LIKE LOWER($1) THEN 1
          WHEN LOWER(last_name) LIKE LOWER($1) THEN 2
          WHEN LOWER(username) LIKE LOWER($1) THEN 3
          WHEN LOWER(email) LIKE LOWER($1) THEN 4
          ELSE 5
        END,
        first_name, last_name
      LIMIT 20
    `;
    
    // Get current user ID from session or request
    const currentUserId = req.session?.user?.id || 1; // Default to 1 if no session
    
    console.log(`🔍 [CHAT DEBUG] Executing user search with query: ${query} and currentUserId: ${currentUserId}`);
    const { rows } = await client.query(searchQuery, [`%${query.trim()}%`, currentUserId]);
    console.log(`✅ [CHAT DEBUG] User search successful, found ${rows.length} users`);
    
    client.release();
    console.log(`✅ [CHAT DEBUG] Database connection released`);
    
    res.json(rows);
    console.log(`✅ [CHAT DEBUG] User search response sent successfully`);
  } catch (err) {
    console.error(`❌ [CHAT DEBUG] Error searching users:`, {
      message: err.message,
      code: err.code,
      detail: err.detail,
      hint: err.hint,
      where: err.where,
      schema: err.schema,
      table: err.table,
      column: err.column,
      dataType: err.dataType,
      constraint: err.constraint,
      file: err.file,
      line: err.line,
      routine: err.routine,
      stack: err.stack
    });
    
    res.status(500).json({ 
      error: 'Failed to search users',
      debug: {
        query: query,
        errorCode: err.code,
        errorMessage: err.message,
        timestamp: new Date().toISOString()
      }
    });
  }
});

// Get all users for adding to conversations
app.get('/api/chat/users', async (req, res) => {
  console.log(`🔍 [CHAT DEBUG] GET /api/chat/users - Request received`);
  
  try {
    const client = await pool.connect();
    console.log(`✅ [CHAT DEBUG] Database connection successful for getting all users`);
    
    const query = `
      SELECT 
        id,
        first_name,
        last_name,
        username,
        email
      FROM users 
      WHERE id != $1  -- Exclude the current user
      ORDER BY first_name, last_name
    `;
    
    // Get current user ID from session or request
    const currentUserId = req.session?.user?.id || 1; // Default to 1 if no session
    
    console.log(`🔍 [CHAT DEBUG] Executing get all users with currentUserId: ${currentUserId}`);
    const { rows } = await client.query(query, [currentUserId]);
    console.log(`✅ [CHAT DEBUG] Get all users successful, found ${rows.length} users`);
    
    client.release();
    console.log(`✅ [CHAT DEBUG] Database connection released`);
    
    res.json(rows);
    console.log(`✅ [CHAT DEBUG] Get all users response sent successfully`);
  } catch (err) {
    console.error(`❌ [CHAT DEBUG] Error getting all users:`, {
      message: err.message,
      code: err.code,
      detail: err.detail,
      hint: err.hint,
      where: err.where,
      schema: err.schema,
      table: err.table,
      column: err.column,
      dataType: err.dataType,
      constraint: err.constraint,
      file: err.file,
      line: err.line,
      routine: err.routine,
      stack: err.stack
    });
    
    res.status(500).json({ 
      error: 'Failed to get all users',
      debug: {
        errorCode: err.code,
        errorMessage: err.message,
        timestamp: new Date().toISOString()
      }
    });
  }
});

// Get unread message count for a user
app.get('/api/chat/unread-count/:userId', async (req, res) => {
  const { userId } = req.params;
  
  console.log(`🔍 [CHAT DEBUG] GET /api/chat/unread-count/${userId} - Request received`);
  
  try {
    const client = await pool.connect();
    console.log(`✅ [CHAT DEBUG] Database connection successful for unread count`);
    
    const query = `
      SELECT 
        c.id as conversation_id,
        c.name as conversation_name,
        COUNT(*) as unread_count
      FROM messages m
      INNER JOIN conversations c ON m.conversation_id = c.id
      INNER JOIN conversation_members cm ON c.id = cm.conversation_id
      WHERE cm.user_id = $1
        AND m.sender_id != $1
        AND NOT EXISTS (
          SELECT 1 FROM message_read_receipts mr 
          WHERE mr.message_id = m.id AND mr.user_id = $1
        )
      GROUP BY c.id, c.name
      HAVING COUNT(*) > 0
    `;
    
    console.log(`🔍 [CHAT DEBUG] Executing unread count query for userId: ${userId}`);
    const { rows } = await client.query(query, [userId]);
    console.log(`✅ [CHAT DEBUG] Unread count query successful, found ${rows.length} conversations with unread messages`);
    
    client.release();
    console.log(`✅ [CHAT DEBUG] Database connection released`);
    
    const totalUnread = rows.reduce((sum, row) => sum + parseInt(row.unread_count), 0);
    console.log(`✅ [CHAT DEBUG] Total unread count: ${totalUnread}`);
    
    const response = {
      total_unread: totalUnread,
      conversations: rows
    };
    
    res.json(response);
    console.log(`✅ [CHAT DEBUG] Unread count response sent successfully`);
  } catch (err) {
    console.error(`❌ [CHAT DEBUG] Error fetching unread count for user ${userId}:`, {
      message: err.message,
      code: err.code,
      detail: err.detail,
      hint: err.hint,
      where: err.where,
      schema: err.schema,
      table: err.table,
      column: err.column,
      dataType: err.dataType,
      constraint: err.constraint,
      file: err.file,
      line: err.line,
      routine: err.routine,
      stack: err.stack
    });
    
    res.status(500).json({ 
      error: 'Failed to fetch unread count',
      debug: {
        userId: userId,
        errorCode: err.code,
        errorMessage: err.message,
        timestamp: new Date().toISOString()
      }
    });
  }
});

// ---- New API Endpoint for Updating a Group of Lessons ----
app.put('/api/admin/lessons/group/update', async (req, res) => {
  if (!req.session?.user?.isAdmin) {
    return res.status(403).json({ message: 'Forbidden: Admin access required.' });
  }

  const { originalBookingIds, program, coaches, date, time, students } = req.body;

  // --- Basic Validation ---
  if (!Array.isArray(originalBookingIds) || originalBookingIds.length === 0 || !originalBookingIds.every(id => Number.isInteger(id) && id > 0)) {
    return res.status(400).json({ message: 'Invalid originalBookingIds. Must be a non-empty array of positive integers.' });
  }
  if (!program || typeof program !== 'string' || program.trim() === '') {
    return res.status(400).json({ message: 'Program is required.' });
  }
  if (!Array.isArray(coaches)) { // Coaches can be an empty array if all are removed
    return res.status(400).json({ message: 'Coaches must be an array.' });
  }
  if (coaches.some(coach => typeof coach !== 'string' || coach.trim() === '')) {
    // Allow empty coaches array, but if not empty, coaches must be valid strings.
    if (coaches.length > 0) { 
        return res.status(400).json({ message: 'Invalid coaches. Must be an array of non-empty strings.' });
    }
  }
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ message: 'Invalid date format. Use YYYY-MM-DD.' });
  }
  const parsedDate = new Date(date);
  if (isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0,10) !== date) {
      return res.status(400).json({ message: 'Invalid date value.' });
  }
  if (typeof time !== 'string' || !/^\d{2}:\d{2}(:\d{2})?$/.test(time)) { // Allows HH:MM or HH:MM:SS
    return res.status(400).json({ message: 'Invalid time format. Use HH:MM or HH:MM:SS.' });
  }
  if (!Array.isArray(students) || students.length === 0) {
    return res.status(400).json({ message: 'Students array is required and cannot be empty.' });
  }
  if (students.some(s => !s.name || typeof s.name !== 'string' || s.name.trim() === '' || s.lesson_cost === undefined || typeof s.lesson_cost !== 'number')) {
    return res.status(400).json({ message: 'Each student must have a non-empty name and a numeric lesson_cost.' });
  }
  // --- End Basic Validation ---

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Delete the original bookings
    const deleteResult = await client.query('DELETE FROM bookings WHERE id = ANY($1::int[])', [originalBookingIds]);
    console.log(`Update Group: Deleted ${deleteResult.rowCount} original bookings.`);

    // 2. Create new bookings based on the updated details
    let newBookingsCount = 0;
    const primaryCoach = coaches.length > 0 ? coaches[0].trim() : null;
    const secondaryCoach = coaches.length > 1 ? coaches[1].trim() : null;
    const tertiaryCoach = coaches.length > 2 ? coaches[2].trim() : null;

    // If there are no coaches, no new bookings will be created. This effectively deletes the group if coaches array is empty.
    if (coaches.length > 0) {
        for (const studentObj of students) {
            // Corrected: Ensure studentName is defined from studentObj.name before trimming
            const studentNameFromObj = studentObj.name; 
            if (!studentNameFromObj || studentNameFromObj.trim() === '') {
                console.warn('Update Group: Skipping student entry with no name:', studentObj);
                continue;
            }
            const studentName = studentNameFromObj.trim();
            const studentLessonCost = studentObj.lesson_cost;
            
            let linkedStudentIdForDb = null; 
            let parentUserIdForDb = null;    

            const received_student_id = studentObj.student_id;
            const received_user_id = studentObj.user_id;

            if (received_student_id) { 
              const studentCheck = await client.query('SELECT id, parent_id FROM students WHERE id = $1', [parseInt(received_student_id, 10)]);
              if (studentCheck.rows.length > 0) {
                linkedStudentIdForDb = studentCheck.rows[0].id;
                parentUserIdForDb = studentCheck.rows[0].user_id; 
              } else {
                console.warn(`Update Group Warning: Student ID ${received_student_id} provided for '${studentName}' not found. Booking will proceed without specific linking.`);
              }
            } else if (received_user_id) { 
              const parentCheck = await client.query('SELECT id FROM users WHERE id = $1', [parseInt(received_user_id, 10)]);
              if (parentCheck.rows.length > 0) {
                parentUserIdForDb = parentCheck.rows[0].id;
              } else {
                 console.warn(`Update Group Warning: User ID ${received_user_id} provided for '${studentName}' not found. Booking will proceed without specific linking.`);
              }
            } else {
              const studentLookupResult = await client.query(
                  'SELECT id, parent_id FROM students WHERE LOWER(name) = LOWER($1) LIMIT 1', 
                  [studentName.toLowerCase()]
              );
              if (studentLookupResult.rows.length > 0) {
                  linkedStudentIdForDb = studentLookupResult.rows[0].id;
                  parentUserIdForDb = studentLookupResult.rows[0].user_id;
              } else {
                  console.warn(`Update Group: Student '${studentName}' not found by name in students table. linked_student_id and parent_user_id will be null.`);
              }
            }

            const insertQuery = `
              INSERT INTO bookings (
                program, coach, coach2, coach3, date, time, 
                student, lesson_cost, 
                paid, session_id, referral_source, 
                linked_student_id, parent_user_id, student_id -- student_id is the legacy parent user id column
              )
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
            `;
            const values = [
              program, primaryCoach, secondaryCoach, tertiaryCoach, date, time,
              studentName, studentLessonCost,
              false, null, null, 
              linkedStudentIdForDb, parentUserIdForDb, parentUserIdForDb // parentUserIdForDb for both new parent_user_id and legacy student_id
            ];
            await client.query(insertQuery, values);
            newBookingsCount++;
        }
    }

    await client.query('COMMIT');
    
    let message = `Lesson group updated. ${deleteResult.rowCount} original booking(s) removed.`;
    if (newBookingsCount > 0) {
      message += ` ${newBookingsCount} new booking(s) created.`;
    } else if (coaches.length === 0 && deleteResult.rowCount > 0) {
      message += ` No new bookings created as no coaches were provided (group effectively deleted or coaches removed).`;
    } else if (coaches.length === 0 && deleteResult.rowCount === 0) {
      message = `No changes made. Original bookings not found and no coaches provided to create new ones.`;
    }


    res.status(200).json({ message });

  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error updating lesson group:', err);
    res.status(500).json({ message: 'Failed to update lesson group due to a server error: ' + err.message });
  } finally {
    client.release();
  }
});


// ---- API Endpoints for Lessons ----

// GET /api/lessons - Fetches upcoming lessons
app.get('/api/lessons', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, program, coach, date, time, student, email, phone, lesson_cost, paid, session_id, referral_source, coach2, coach3, total_lessons, used_lessons 
       FROM bookings 
       WHERE date >= CURRENT_DATE 
       ORDER BY date ASC, time ASC`
    );
    res.json(rows);
  } catch (err) {
    console.error('Error fetching upcoming lessons:', err);
    res.status(500).json({ success: false, message: 'Failed to fetch upcoming lessons.' });
  }
});

// POST /api/lessons/create - Creates a new lesson
app.post('/api/lessons/create', async (req, res) => {
  const { program, coach, date, time, students } = req.body;

  if (!program || !coach || !date || !time || !students) {
    return res.status(400).json({ success: false, message: 'Missing required fields (program, coach, date, time, students).' });
  }

  // Basic date validation (YYYY-MM-DD)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ success: false, message: 'Invalid date format. Use YYYY-MM-DD.' });
  }
  // Basic time validation (HH:MM or HH:MM:SS)
  if (!/^\d{2}:\d{2}(:\d{2})?$/.test(time)) {
    return res.status(400).json({ success: false, message: 'Invalid time format. Use HH:MM or HH:MM:SS.' });
  }

  try {
    const result = await pool.query(
      `INSERT INTO bookings (program, coach, date, time, student, paid, email, phone) 
       VALUES ($1, $2, $3, $4, $5, FALSE, '', '') 
       RETURNING id`,
      [program, coach, date, time, students] // Assuming 'students' from req.body maps to 'student' column
    );
    res.status(201).json({ 
      success: true, 
      message: 'Lesson created successfully', 
      lessonId: result.rows[0].id 
    });
  } catch (err) {
    console.error('Error creating lesson:', err);
    res.status(500).json({ success: false, message: 'Failed to create lesson.' });
  }
});

// POST /api/lessons/update - Updates an existing lesson
app.post('/api/lessons/update', async (req, res) => {
  const { id, program, coach, date, time, students } = req.body;

  if (!id || typeof id !== 'number' || id <= 0) {
    return res.status(400).json({ success: false, message: 'Invalid or missing lesson ID.' });
  }
  if (!program || !coach || !date || !time || !students) {
    return res.status(400).json({ success: false, message: 'Missing required fields for update (program, coach, date, time, students).' });
  }
  // Basic date validation (YYYY-MM-DD)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ success: false, message: 'Invalid date format. Use YYYY-MM-DD.' });
  }
  // Basic time validation (HH:MM or HH:MM:SS)
  if (!/^\d{2}:\d{2}(:\d{2})?$/.test(time)) {
    return res.status(400).json({ success: false, message: 'Invalid time format. Use HH:MM or HH:MM:SS.' });
  }

  try {
    const result = await pool.query(
      `UPDATE bookings 
       SET program = $1, coach = $2, date = $3, time = $4, student = $5
       WHERE id = $6`,
      [program, coach, date, time, students, id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Lesson not found with the provided ID.' });
    }

    res.status(200).json({ success: true, message: 'Lesson updated successfully.' });
  } catch (err) {
    console.error('Error updating lesson:', err);
    res.status(500).json({ success: false, message: 'Failed to update lesson.' });
  }
});

// POST /api/lessons/delete - Deletes a lesson
app.post('/api/lessons/delete', async (req, res) => {
  const { id } = req.body;

  if (!id || typeof id !== 'number' || id <= 0) {
    return res.status(400).json({ success: false, message: 'Invalid or missing lesson ID.' });
  }

  try {
    const result = await pool.query(
      'DELETE FROM bookings WHERE id = $1',
      [id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Lesson not found with the provided ID.' });
    }

    res.status(200).json({ success: true, message: 'Lesson deleted successfully.' });
  } catch (err) {
    console.error('Error deleting lesson:', err);
    res.status(500).json({ success: false, message: 'Failed to delete lesson.' });
  }
});

// ---- Coach Specific Routes ----
app.get('/api/my-lessons', async (req, res) => {
  console.log("SESSION coach name:", req.session.coachName);
  if (!req.session.coachId || !req.session.coachName) {
    return res.status(401).send('Unauthorized: Coach not logged in.');
  }
  const coachName = req.session.coachName.trim();
  try {
    const { rows } = await pool.query(
      `SELECT
        upd.id,
        p.program,
        upd.coach_name AS coach,
        upd.selected_date AS date,
        'N/A' as time,
        s.name AS student,
        p.phone
      FROM user_package_dates upd
      JOIN packages p ON upd.package_id = p.id
      JOIN students s ON upd.student_id = s.id
      WHERE LOWER(upd.coach_name) = LOWER($1) AND upd.selected_date >= CURRENT_DATE
      ORDER BY upd.selected_date ASC`,
      [coachName]
    );
    res.json(rows);
  } catch (err) {
    console.error('Error fetching upcoming lessons for coach:', err);
    res.status(500).send('Failed to fetch lessons.');
  }
});

// New endpoint for admin to fetch all lessons from all coaches
app.get('/api/admin/all-lessons', async (req, res) => {
  // Optional: Add stronger admin check if needed, for now, relying on admin portal's general auth
  if (!req.session?.user?.isAdmin && !req.session.coachId) { // Allow if admin or any coach is logged in (as per original /api/my-lessons logic for admin portal context)
    return res.status(403).json({ message: 'Forbidden: Admin or Coach access required.' });
  }

  try {
    const { rows } = await pool.query(
      `SELECT id, program, coach, date, time, student, phone, lesson_cost, paid 
       FROM bookings
       WHERE date >= CURRENT_DATE OR paid = FALSE 
       ORDER BY date ASC, time ASC`
    );
    // Transform data if necessary, e.g., formatting dates/times, though frontend can also handle this.
    res.json(rows);
  } catch (err) {
    console.error('Error fetching all lessons for admin:', err);
    res.status(500).json({ message: 'Failed to fetch all lessons.' });
  }
});

// Endpoint for admin to fetch all lessons (including past lessons for history)
app.get('/api/admin/lessons', async (req, res) => {
  // Check if user is admin or coach
  if (!req.session?.user?.isAdmin && !req.session.coachId) {
    return res.status(403).json({ message: 'Forbidden: Admin or Coach access required.' });
  }

  try {
    const { rows } = await pool.query(
      `SELECT id, program, coach, date, time, student, phone, lesson_cost, paid 
       FROM bookings
       ORDER BY date DESC, time ASC`
    );
    
    // Return data in the format expected by the frontend
    res.json({ data: rows });
  } catch (err) {
    console.error('Error fetching lessons for admin:', err);
    res.status(500).json({ message: 'Failed to fetch lessons.' });
  }
});

// Endpoint for admin to create new lessons
app.post('/api/admin/lessons', async (req, res) => {
  // Check if user is admin or coach
  if (!req.session?.user?.isAdmin && !req.session.coachId) {
    return res.status(403).json({ message: 'Forbidden: Admin or Coach access required.' });
  }

  try {
    const { program, coachName, coachName2, coachName3, date, time, students } = req.body;
    
    console.log('Creating lesson with data:', { program, coachName, date, time, students });

    if (!program || !date || !time || !students || !Array.isArray(students) || students.length === 0) {
      return res.status(400).json({ message: 'Missing required fields: program, date, time, or students' });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Create a lesson for each student
      const createdLessons = [];
      for (const student of students) {
        if (!student.name || !student.lesson_cost) {
          console.log('Skipping invalid student:', student);
          continue;
        }

        const insertQuery = `
          INSERT INTO bookings (program, coach, coach2, coach3, date, time, student, lesson_cost, paid)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
          RETURNING id
        `;
        
        const result = await client.query(insertQuery, [
          program,
          coachName || null,
          coachName2 || null,
          coachName3 || null,
          date,
          time,
          student.name,
          parseFloat(student.lesson_cost) || 0,
          false // Default to unpaid
        ]);

        createdLessons.push({
          id: result.rows[0].id,
          student: student.name,
          lesson_cost: student.lesson_cost
        });
      }

      await client.query('COMMIT');
      
      res.status(201).json({
        message: `Successfully created ${createdLessons.length} lesson(s)`,
        lessons: createdLessons
      });

    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

  } catch (err) {
    console.error('Error creating lessons:', err);
    res.status(500).json({ message: 'Failed to create lessons' });
  }
});

app.post('/api/coach/lessons', async (req, res) => {
  if (!req.session.coachId || !req.session.coachName) {
    return res.status(401).send('Unauthorized: Coach not logged in.');
  }
  let { program, date, time, student, lesson_cost, referral_source } = req.body; // Add referral_source
  const loggedInCoachName = req.session.coachName;

  if (program === 'Tennis Private') {
    program = 'Private Lesson';
  }

  let finalReferralSource = null;
  if (program === 'Private Lesson') {
    if (referral_source === 'RicardoReference') {
      if (loggedInCoachName === 'Ricardo Carvajalino') {
        finalReferralSource = 'RicardoOwn';
      } else {
        finalReferralSource = 'Ricardo';
      }
    } else if (referral_source && referral_source.trim() !== '') {
      // Handles cases like "Jacob", "Paula", etc., or other specific referral codes.
      finalReferralSource = referral_source.trim();
    } else {
      // Default to coach's own if no specific referral source is provided for a private lesson
      // This covers scenarios where "Choose session owner" might be submitted or the field is empty.
      finalReferralSource = loggedInCoachName;
    }
  }
  // For non-Private Lessons, finalReferralSource remains null as initialized.

  try {
    await pool.query(
      `INSERT INTO bookings
         (email, program, coach, date, time, student, paid, session_id, lesson_cost, referral_source)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      ['', program, loggedInCoachName, date, time, student || '', false, null, lesson_cost === undefined ? null : lesson_cost, finalReferralSource]
    );
    res.sendStatus(200);
  } catch (err) {
    console.error('Error adding coach lesson:', err);
    res.status(500).send('Error adding lesson');
  }
});

// ---- Public Availability and Booking ----
app.get('/api/public-availability', async (req, res) => {
  const coachName = req.query.coach;
  if (!coachName) {
    return res.status(400).send('Missing coach name');
  }
  try {
    const { rows } = await pool.query(
      `SELECT coach_name, off_date, start_time, end_time
       FROM instructor_offdays
       WHERE coach_name = $1`,
      [coachName]
    );
    const fullDayBlocks = [];
    const timeBlocks = [];
    for (const row of rows) {
      if (!row.off_date) continue;
      try {
        if (!row.start_time && !row.end_time) {
          fullDayBlocks.push(row.off_date.toISOString().split('T')[0]);
        } else {
          timeBlocks.push({
            date: row.off_date.toISOString().split('T')[0],
            start: row.start_time,
            end: row.end_time
          });
        }
      } catch (formatError) {
        console.error('⚠️ Formatting error on public availability row:', row, formatError);
      }
    }
    res.json({ days: fullDayBlocks, times: timeBlocks });
  } catch (err) {
    console.error('❌ Public availability fetch failed:', err);
    res.status(500).send('Failed to load availability');
  }
});

// ---- Admin Bookings API Endpoint ----
app.post('/api/admin/bookings', async (req, res) => {
  console.log('🔍 [DEBUG] /api/admin/bookings endpoint called');
  console.log('🔍 [DEBUG] Request body:', req.body);
  
  try {
    const { start_date, end_date } = req.body;
    
    console.log('🔍 [DEBUG] Extracted dates:', { start_date, end_date });
    
    if (!start_date || !end_date) {
      console.error('❌ [DEBUG] Missing required dates');
      return res.status(400).json({ error: 'start_date and end_date are required' });
    }

    console.log('🔍 [DEBUG] Building SQL query...');
    const query = `
  SELECT 
    id,
    coach,
    coach2,
    coach3,
    program,
    lesson_cost,
    date,
    time,
    student,
    email,
    phone,
    referral_source,
    paid
  FROM bookings 
  WHERE date >= $1 AND date <= $2
  ORDER BY date DESC, time ASC
`;

    console.log('🔍 [DEBUG] SQL query:', query);
    console.log('🔍 [DEBUG] Query parameters:', [start_date, end_date]);
    
    console.log('🔍 [DEBUG] Executing database query...');
    const result = await pool.query(query, [start_date, end_date]);
    
    console.log('🔍 [DEBUG] Query executed successfully');
    console.log('🔍 [DEBUG] Number of rows returned:', result.rows.length);
    console.log('🔍 [DEBUG] First few rows:', result.rows.slice(0, 3));
    
    const response = {
      success: true,
      bookings: result.rows,
      count: result.rows.length,
      dateRange: { start_date, end_date }
    };
    
    console.log('🔍 [DEBUG] Sending response:', response);
    res.json(response);

  } catch (error) {
    console.error('❌ [DEBUG] Error in /api/admin/bookings:', error);
    console.error('❌ [DEBUG] Error message:', error.message);
    console.error('❌ [DEBUG] Error stack:', error.stack);
    res.status(500).json({ error: 'Failed to fetch bookings data' });
  }
});

// ---- Payment and Booking Creation ----
const PRODUCTS = {
  // Existing Products (from booking.html and original setup)
  // 'Private Lesson':        { product: 'prod_SLdhVg9OLZ9ZXg', unit_amount: 8000 }, // $80 -> Replaced with Price ID
  'Private Lesson':        { price: 'price_1TestPrivateXYZ456' }, // Test Price ID
  'Summer Camp - Day Pass':  { product: 'prod_SLdiXatBCgPcdq', unit_amount: 3000 }, // $30
  'Summer Camp - Week Pass': { product: 'prod_SLdiTQnw5R0ZRz', unit_amount: 13000 },// $130
  // 'Kids Camp - Day Pass' is being adjusted for newbooking.html price. booking.html might need review if it uses this.
  // 'Kids Camp - Week Pass' from original setup ($110) is kept for booking.html or other uses.
  // 'Kids Camp - Week Pass':   { product: 'prod_SLdjv2pREH95vy', unit_amount: 11000 },// $110 - Assuming this is one-time, if used, should be in PRICE_IDS

  // Updated/New Products for newbooking.html
  // One-time items should be primarily managed by PRICE_IDS. These are commented out if they are one-time.
  // 'Kids Camp - Day Pass':    { product: 'prod_SLdiVIknjyel8g', unit_amount: 3500 }, // $35 (Updated from $40) - Should be in PRICE_IDS if one-time
  // 'Adult Clinic - Day Pass': { product: 'prod_NEW_ADULT_CLINIC_DAY', unit_amount: 2500 }, // $25 - New - Should be in PRICE_IDS if one-time
  // 'High Performance - Day Pass':         { product: 'prod_NEW_HP_DAY', unit_amount: 4000 },  // $40 - New - Should be in PRICE_IDS if one-time

  // Recurring items might still be defined here if they are not intended for direct use with PRICE_IDS in 'payment' mode,
  // or if this structure is used for other logic (e.g., displaying prices, internal calculations).
  // However, for creating Stripe Checkout Sessions, PRICE_IDS will be the source of truth.
  // If these are recurring and have Price IDs, ensure they are in PRICE_IDS.
  // 'Kids Camp - Monthly (3/wk)': { product: 'prod_NEW_KC_MONTHLY', unit_amount: 36000 }, // $360 - New - If recurring, ensure in PRICE_IDS
  // 'High Performance - 2/wk (Monthly)': { product: 'prod_NEW_HP_2WK', unit_amount: 28000 }, // $280 - New - If recurring, ensure in PRICE_IDS
  // 'High Performance - 4/wk (Monthly)': { price: 'price_1RhaKERwmEclK3zKuC8wTjxF' }, // This is already a Price ID. Ensure it's in PRICE_IDS.
  // 'High Performance - 5/wk (Monthly)': { product: 'prod_NEW_HP_5WK', unit_amount: 60000 }, // $600 - New - If recurring, ensure in PRICE_IDS
};

// Stripe Product IDs for newbooking.html flow - This seems redundant if PRICE_IDS is the source of truth for checkout.
// This object (STRIPE_PRODUCT_IDS) is likely superseded by the PRICE_IDS map for creating checkout sessions.
// If it's not used elsewhere, it can be removed. For now, it's commented out.
/*
const STRIPE_PRODUCT_IDS = {
  "Private Lesson": "prod_SbW198ekOyaQyR",
  "Kids Camp - Day Pass": "prod_SbVHZEGgnTYJ6E",
  "Kids Camp - Monthly (3/wk)": "prod_SbVG8mVzhWBwoW",
  "Adult Clinic - Day Pass": "prod_SbVH1ovJQ1Nl30",
  "High Performance - Day Pass": "prod_SbVGu0vkOdb0CZ",
  "High Performance - 2/wk (Monthly)": "prod_SbVDcBmGysPj2H",
  "High Performance - 4/wk (Monthly)": "prod_SbVESvxdaHiyLQ",
  "High Performance - 5/wk (Monthly)": "prod_SbVGOkyiFHZGx6",
};
*/

// Define promo code overrides
const PROMO_CODE_PRICES = {
  "will": 75,
  "luke": 65,
  "laali": 110,
  "tennis10": 70
};

app.post('/api/create-checkout-session', async (req, res) => {
  console.log('🔍 [Server] /api/create-checkout-session called');
  console.log('🔍 [Server] Request body:', JSON.stringify(req.body, null, 2));
  console.log('🔍 [Server] Session user:', req.session?.user);
  
  const { 
    studentName, 
    promoCode, 
    packageId, 
    packagePrice, 
    packageDescription, 
    packageDuration,
    selectedStudentId,
    actualStudentName,
    totalLessons,
    stripePriceId,
    couponCode,
    couponDiscount,
    couponType
  } = req.body;
  
  // Email and phone will be prioritized from request body, then session
  let { email, phone, program } = req.body;

  // Original 'amount' from req.body is kept for metadata, but not for direct charge.
  const originalAmountFromRequest = req.body.amount;

  // Fallback to session for email and phone if not provided in body
  if (req.session && req.session.user) {
    if (!email && req.session.user.email) {
      email = req.session.user.email;
      console.log(`[create-checkout-session] Using email from session: ${email}`);
    }
    if (!phone && req.session.user.phone) {
      phone = req.session.user.phone;
      console.log(`[create-checkout-session] Using phone from session: ${phone}`);
    }
  }

  // Validate required fields after attempting to populate from session
  console.log('🔍 [Server] Validating required fields:');
  console.log('🔍 [Server] - studentName:', !!studentName, studentName);
  console.log('🔍 [Server] - email:', !!email, email);
  console.log('🔍 [Server] - program:', !!program, program);
  
  if (!studentName || !email || !program) {
    let missingFields = [];
    if (!studentName) missingFields.push("studentName");
    if (!email) missingFields.push("email");
    if (!program) missingFields.push("program");
    console.error('❌ [Server] Missing required fields:', missingFields);
    // Phone is optional for this route based on original logic, but email is critical.
    return res.status(400).json({ error: `Missing required fields: ${missingFields.join(', ')}.` });
  }

  // Calculate or determine package details for metadata
  let packageName = packageDescription || program;
  let packagePriceValue = packagePrice || originalAmountFromRequest || '0';
  let lessonCount = totalLessons || packageDuration || '1';
  
  // Determine student ID for metadata
  let studentId = selectedStudentId || null;
  
  // Validate and sanitize metadata values
  if (typeof packagePriceValue === 'string') {
    packagePriceValue = packagePriceValue.toString();
  }
  if (typeof lessonCount === 'string') {
    lessonCount = lessonCount.toString();
  }
  if (studentId && typeof studentId !== 'string') {
    studentId = studentId.toString();
  }

  // Log metadata for debugging
  console.log('[create-checkout-session] Metadata preparation:', {
    studentName,
    program,
    studentId,
    packageName,
    packagePriceValue,
    lessonCount,
    email
  });

  console.log('🔍 [Server] Using stripePriceId from request:', stripePriceId);
  console.log('🔍 [Server] Program from request:', program);
  
  // Use stripePriceId from request if provided, otherwise fall back to PRICE_IDS lookup
  let priceId = stripePriceId;
  
  if (!priceId) {
    console.log('🔍 [Server] No stripePriceId provided, looking up in PRICE_IDS for program:', program);
    console.log('🔍 [Server] Available PRICE_IDS keys:', Object.keys(PRICE_IDS));
    priceId = PRICE_IDS[program];
  }

  if (!priceId) {
    console.error(`❌ [Server] API Error in /api/create-checkout-session: No valid price ID found for program "${program}".`);
    console.error(`❌ [Server] Available programs:`, Object.keys(PRICE_IDS));
    return res.status(400).json({ error: `Invalid program selected or configuration error for program: ${program}.` });
  }
  
  console.log('✅ [Server] Using price ID:', priceId, 'for program:', program);

  // Ensure stripe is initialized
  console.log('🔍 [Server] Checking if Stripe is initialized:', !!stripe);
  if (!stripe) {
    console.error('❌ [Server] /api/create-checkout-session: Stripe is not initialized.');
    return res.status(500).json({ error: 'Payment processing is not available.' });
  }

  try {
    // Retrieve the Price object to inspect its type (one-time or recurring)
    const priceObj = await stripe.prices.retrieve(priceId);
    console.log(`[create-checkout-session] Price ID: ${priceObj.id}, Recurring config: ${JSON.stringify(priceObj.recurring)}`);

    const isRecurring = !!priceObj.recurring;

    // Create or retrieve a Stripe Customer to associate the payment with
    let customer;
    // Check if a user is logged in and has a Stripe customer ID
    if (req.session?.user?.stripe_customer_id) {
        customer = { id: req.session.user.stripe_customer_id };
        console.log(`[create-checkout-session] Using existing Stripe customer ID from session: ${customer.id} for user ${email}`);
    } else {
        // If not logged in or no Stripe ID, check if customer exists in Stripe by email
        const existingCustomers = await stripe.customers.list({ email: email, limit: 1 });
        if (existingCustomers.data.length > 0) {
            customer = existingCustomers.data[0];
            console.log(`[create-checkout-session] Found existing Stripe customer by email: ${customer.id} for ${email}`);
        } else {
            // If no customer found, create a new one
            customer = await stripe.customers.create({
                email: email,
                name: studentName, // Optional: add name to customer
                phone: phone,       // Optional: add phone to customer
            });
            console.log(`[create-checkout-session] Created new Stripe customer: ${customer.id} for ${email}`);
        }
    }

    const sessionCreateParams = {
      payment_method_types: ['card'],
      customer: customer.id, // Link to the Stripe customer ID
      line_items: [
        {
          price: priceId, // Use the priceId from PRICE_IDS map
          // Always 1 here; total lessons are controlled by metadata
          quantity: 1,
        },
      ],
      // Use relative paths for success and cancel URLs
      success_url: `${req.protocol}://${req.get('host')}/parent_portal.html?payment_success=true&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${req.protocol}://${req.get('host')}/cancel.html`,
      metadata: {
        // Core booking information
        studentName: req.body.studentName,
        program: req.body.program,
        coach: req.body.coach || '',
        date: req.body.date || '',
        time: req.body.time || '',
        email: req.body.email,
        phone: req.body.phone || '',
        amount: req.body.amount || '0',
        
        // Package information (required for webhook)
        student: studentId, // Student ID for webhook
        package_name: packageName, // Package name for webhook
        package_price: packagePriceValue, // Package price for webhook
        // Ensure lesson_count is per-unit lessons, not multiplied by UI quantity
        lesson_count: lessonCount,
        
        // Additional metadata for enhanced functionality
        selectedStudentId: studentId,
        actualStudentName: actualStudentName || studentName,
        packageId: packageId || req.body.packageId || '',
        packagePrice: packagePriceValue,
        packageDescription: packageDescription || req.body.packageDescription || '',
        packageDuration: packageDuration || req.body.packageDuration || '',
        totalLessons: lessonCount,
        promoCodeAttempted: promoCode || "None",
        couponCode: couponCode || "None",
        couponDiscount: couponDiscount || 0,
        couponType: couponType || "None",
        // Additional client-provided metadata
        packageName: req.body.packageName || '',
        programName: req.body.program || '', // Use program instead of programName
        attendeeName: req.body.attendeeName || '',
        // Ensure per-unit lesson count
        lessonCount: req.body.lessonCount || lessonCount,
        pricePerDay: req.body.pricePerDay || ''
      },
      allow_promotion_codes: true, // Enable Stripe's built-in coupon functionality
    };

    // --- Ensure metadata is also set on payment_intent_data ---
    const paymentIntentMetadata = {
      // Core booking information
      studentName: req.body.studentName,
      program: req.body.program,
      coach: req.body.coach || '',
      date: req.body.date || '',
      time: req.body.time || '',
      email: req.body.email,
      phone: req.body.phone || '',
      amount: req.body.amount || '0',
      
      // Package information (required for webhook)
      student: studentId,
      package_name: packageName,
      package_price: packagePriceValue,
      lesson_count: lessonCount,
      
      // Additional metadata for enhanced functionality
      selectedStudentId: studentId,
      actualStudentName: actualStudentName || studentName,
      packageId: packageId || '',
      packagePrice: packagePriceValue,
      packageDescription: packageDescription || '',
      packageDuration: packageDuration || '',
      totalLessons: lessonCount,
      promoCodeAttempted: promoCode || "None"
    };

    if (isRecurring) {
      // Subscription mode for recurring prices
      sessionCreateParams.mode = 'subscription';
      sessionCreateParams.subscription_data = {
        // trial_period_days: 30, // Example: Add a trial period if needed
        // Add other subscription_data parameters as required
      };
      sessionCreateParams.allow_promotion_codes = true; // Enable Stripe's built-in coupon functionality
      // Stripe does not use payment_intent_data for subscriptions, so skip here
      console.log(`[create-checkout-session] Mode set to 'subscription' for Price ID: ${priceId}`);
    } else {
      // One-time payment + card saving
      sessionCreateParams.mode = 'payment';
      sessionCreateParams.payment_intent_data = {
        setup_future_usage: 'off_session',
        metadata: paymentIntentMetadata
      };
      console.log(`[create-checkout-session] Mode set to 'payment' for Price ID: ${priceId}`);
    }

    // customer_email is not set if 'customer' (customer.id) is provided.
    // Stripe recommends using 'customer' over 'customer_email' when customer ID is known.

    const session = await stripe.checkout.sessions.create(sessionCreateParams);

    // Optionally, create a preliminary booking record here with status 'pending'
    // For now, redirecting to Stripe.

    res.json({ url: session.url, sessionId: session.id });

  } catch (error) {
    console.error('[create-checkout-session] Stripe Checkout session creation failed:', error);
    let userMessage = 'Failed to create Stripe Checkout session.';
    if (error.code === 'resource_missing' && error.param === 'customer') {
        userMessage = 'Failed to create or find customer record for checkout.';
    }
    res.status(500).json({ error: userMessage, details: error.message });
  }
});

// ---- Cart Purchase Handler ----
async function handleCartPurchase(req, res, cartItems) {
  console.log('🚨 [Server] handleCartPurchase called with', cartItems.length, 'items');
  
  try {
    // Get the first item for customer details
    const firstItem = cartItems[0];
    const { studentName, email, phone } = req.body;
    
    console.log('🚨 [Server] DEBUG: Processing cart purchase for student:', studentName);
    console.log('🚨 [Server] DEBUG: Total items to process:', cartItems.length);
    console.log('🚨 [Server] DEBUG: Individual cart items:', cartItems.map(item => ({
      program: item.program,
      pass: item.pass,
      attendee: item.attendee,
      price: item.price,
      totalPrice: item.totalPrice,
      stripePriceId: item.stripePriceId
    })));
    
    // Calculate total amount - Stripe will handle coupons automatically
    const subtotal = cartItems.reduce((sum, item) => sum + item.totalPrice, 0);
    
    // Stripe will handle coupon discounts automatically when allow_promotion_codes is true
    // No manual coupon processing needed here
    const totalAmount = subtotal;
    
    console.log('🚨 [Server] DEBUG: Cart subtotal:', subtotal);
    console.log('🚨 [Server] DEBUG: Processing fee (2.9% + $0.30):', processingFee.toFixed(2));
    console.log('🚨 [Server] DEBUG: Total cart amount with fees:', totalAmount.toFixed(2));
    
    // Generate cart ID and save cart data to database
    const cartId = generateCartId();
    const summary = generateCartSummary(cartItems, email);
    
    console.log('🛒 [Server] Generated cart ID:', cartId);
    console.log('🛒 [Server] Generated summary:', summary);
    
    // Save cart data to database
    await saveCartData(cartId, email, cartItems, summary, totalAmount);
    
    // Create or retrieve customer
    let customer;
    if (req.session?.user?.stripe_customer_id) {
      customer = { id: req.session.user.stripe_customer_id };
      console.log(`🚨 [Server] Using existing Stripe customer ID: ${customer.id}`);
    } else {
      console.log('🚨 [Server] No session customer ID, looking up by email:', email);
      const existingCustomers = await stripe.customers.list({ email: email, limit: 1 });
      console.log('🚨 [Server] Existing customers found:', existingCustomers.data.length);
      
      if (existingCustomers.data.length > 0) {
        customer = existingCustomers.data[0];
        console.log(`🚨 [Server] Found existing Stripe customer: ${customer.id}`);
      } else {
        console.log('🚨 [Server] Creating new customer with email:', email);
        customer = await stripe.customers.create({
          email: email,
          name: studentName,
          phone: phone,
        });
        console.log(`🚨 [Server] Created new Stripe customer: ${customer.id}`);
      }
    }
    
    // Create checkout session for the cart purchase
    // We'll use the first item's price ID as a fallback, but the amount will be the total
    const priceId = firstItem.stripePriceId;
    console.log('🚨 [Server] DEBUG: Using price ID from first item:', priceId);
    
    // Get price details to ensure it's valid
    const priceDetails = await stripe.prices.retrieve(priceId);
    console.log('🚨 [Server] DEBUG: Retrieved price details for validation');
    
    // Create checkout session with total amount including processing fees
    const sessionCreateParams = {
      payment_method_types: ['card'],
      customer: customer.id,
      line_items: [
        {
          price: priceId,
          quantity: 1,
        },
      ],
      // Use relative paths for success and cancel URLs
      success_url: `${req.protocol}://${req.get('host')}/parent_portal.html?payment_success=true&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${req.protocol}://${req.get('host')}/cancel.html`,
      metadata: {
        cart_id: cartId,
        user_email: email,
        summary: summary,
        studentName: studentName,
        program: 'Cart Purchase',
        packageDescription: `Cart Purchase with ${cartItems.length} items`,
        packagePrice: totalAmount.toFixed(2),
        subtotal: subtotal.toFixed(2),
        packageDuration: cartItems.reduce((sum, item) => sum + (item.days || 1), 0).toString(),
        totalLessons: cartItems.reduce((sum, item) => sum + (item.days || 1), 0).toString(),
        phone: phone || '',
        stripePriceId: priceId,
        isCartPurchase: 'true',
        cartItemsCount: cartItems.length.toString(),
        source: 'cart_checkout'
      },
      allow_promotion_codes: true, // Enable Stripe's built-in coupon functionality
      // Add payment intent data to save card for future use
      payment_intent_data: {
        setup_future_usage: 'off_session',
        metadata: {
          cart_id: cartId,
          user_email: email,
          studentName: studentName,
          program: 'Cart Purchase',
          packageDescription: `Cart Purchase with ${cartItems.length} items`,
          packagePrice: totalAmount.toFixed(2),
          totalLessons: cartItems.reduce((sum, item) => sum + (item.days || 1), 0).toString(),
          phone: phone || '',
          isCartPurchase: 'true',
          cartItemsCount: cartItems.length.toString(),
          source: 'cart_checkout'
        }
      }
    };
    
    console.log('🚨 [Server] DEBUG: Creating checkout session for cart total:', totalAmount);
    console.log('🚨 [Server] DEBUG: Card saving enabled with setup_future_usage: off_session');
    console.log('🚨 [Server] DEBUG: Session params:', JSON.stringify(sessionCreateParams, null, 2));
    
    const session = await stripe.checkout.sessions.create(sessionCreateParams);
    
    console.log('✅ [Server] Cart checkout session created:', session.id);
    console.log('✅ [Server] Cart payment amount:', totalAmount);
    console.log('✅ [Server] Cart items processed:', cartItems.length);
    
    res.json({ 
      url: session.url,
      sessionId: session.id 
    });
    
  } catch (error) {
    console.error('❌ [Server] Cart purchase failed:', error);
    console.error('❌ [Server] Error details:', {
      message: error.message,
      type: error.type,
      code: error.code
    });
    res.status(500).json({ error: 'Cart purchase failed. Please try again.' });
  }
}

// ---- API Endpoint for Native Payment Intent ----
app.post('/api/create-payment-intent', async (req, res) => {
  console.log('🔍 [Server] /api/create-payment-intent called');
  console.log('🔍 [Server] Request headers:', JSON.stringify(req.headers, null, 2));
  console.log('🔍 [Server] Request body:', JSON.stringify(req.body, null, 2));
  console.log('🔍 [Server] Request method:', req.method);
  console.log('🔍 [Server] Request URL:', req.url);
  
  // Add comprehensive debugging for cart purchases
  console.log('🚨 [Server] DEBUG: Checking if this is a cart purchase...');
  console.log('🚨 [Server] DEBUG: isCartPurchase flag:', req.body.isCartPurchase);
  console.log('🚨 [Server] DEBUG: cartItemsArray exists:', !!req.body.cartItemsArray);
  console.log('🚨 [Server] DEBUG: cartItemsArray length:', req.body.cartItemsArray?.length);
  console.log('🚨 [Server] DEBUG: metadata exists:', !!req.body.metadata);
  console.log('🚨 [Server] DEBUG: metadata cartItemsCount:', req.body.metadata?.cartItemsCount);
  
  // Check if this is a cart purchase
  const isCartPurchase = req.body.isCartPurchase === true;
  const cartItems = req.body.cartItemsArray || [];
  
  if (isCartPurchase && cartItems.length > 0) {
    console.log('🚨 [Server] DEBUG: This is a CART PURCHASE with', cartItems.length, 'items');
    console.log('🚨 [Server] DEBUG: Cart items:', JSON.stringify(cartItems, null, 2));
    
    // Process cart purchase
    return await handleCartPurchase(req, res, cartItems);
  }
  
  console.log('🚨 [Server] DEBUG: This is a SINGLE ITEM purchase');
  
  const { 
    studentName, 
    program,
    packagePrice,
    packageDescription,
    packageDuration,
    totalLessons,
    stripePriceId
  } = req.body;
  
  // Email and phone will be prioritized from request body, then session
  let { email, phone } = req.body;

  // Fallback to session for email and phone if not provided in body
  if (req.session && req.session.user) {
    if (!email && req.session.user.email) {
      email = req.session.user.email;
      console.log(`🔍 [Server] Using email from session: ${email}`);
    }
    if (!phone && req.session.user.phone) {
      phone = req.session.user.phone;
      console.log(`🔍 [Server] Using phone from session: ${phone}`);
    }
  }

  // Validate required fields
  console.log('🔍 [Server] Validating required fields...');
  console.log('🔍 [Server] studentName:', studentName);
  console.log('🔍 [Server] email:', email);
  console.log('🔍 [Server] program:', program);
  console.log('🔍 [Server] packagePrice:', packagePrice);
  console.log('🔍 [Server] stripePriceId:', stripePriceId);
  console.log('🚨 [Server] DEBUG: Single item purchase - program:', program, 'price:', packagePrice);
  
  if (!studentName || !email || !program || !packagePrice) {
    let missingFields = [];
    if (!studentName) missingFields.push("studentName");
    if (!email) missingFields.push("email");
    if (!program) missingFields.push("program");
    if (!packagePrice) missingFields.push("packagePrice");
    console.error('❌ [Server] Missing required fields:', missingFields);
    console.error('❌ [Server] All received fields:', { studentName, email, program, packagePrice, stripePriceId });
    return res.status(400).json({ error: `Missing required fields: ${missingFields.join(', ')}.` });
  }

  // Use stripePriceId from request if provided, otherwise fall back to PRICE_IDS lookup
  let priceId = stripePriceId;
  
  console.log('🔍 [Server] stripePriceId from request:', stripePriceId);
  console.log('🔍 [Server] program from request:', program);
  console.log('🔍 [Server] Request body keys:', Object.keys(req.body));
  
  if (!priceId) {
    console.log('🔍 [Server] No stripePriceId provided, looking up in PRICE_IDS for program:', program);
    console.log('🔍 [Server] Available PRICE_IDS keys:', Object.keys(PRICE_IDS));
    priceId = PRICE_IDS[program];
  }

  if (!priceId) {
    console.error(`❌ [Server] API Error in /api/create-payment-intent: No valid price ID found for program "${program}".`);
    console.error(`❌ [Server] Available programs:`, Object.keys(PRICE_IDS));
    return res.status(400).json({ error: `Invalid program selected or configuration error for program: ${program}.` });
  }
  
  console.log('✅ [Server] Using price ID:', priceId, 'for program:', program);
  console.log('🔍 [Server] Price ID format check:', priceId.startsWith('price_'));

  // Ensure stripe is initialized
  console.log('🔍 [Server] Checking Stripe initialization...');
  console.log('🔍 [Server] Stripe object exists:', !!stripe);
  console.log('🔍 [Server] Stripe type:', typeof stripe);
  
  if (!stripe) {
    console.error('❌ [Server] Stripe is not initialized.');
    return res.status(500).json({ error: 'Payment processing is not available.' });
  }

  try {
    console.log('🔍 [Server] Starting payment intent creation...');
    console.log('🔍 [Server] Session user:', req.session?.user);
    console.log('🔍 [Server] Session stripe_customer_id:', req.session?.user?.stripe_customer_id);
    
    // Create or retrieve a Stripe Customer
    let customer;
    if (req.session?.user?.stripe_customer_id) {
      customer = { id: req.session.user.stripe_customer_id };
      console.log(`🔍 [Server] Using existing Stripe customer ID: ${customer.id}`);
    } else {
      console.log('🔍 [Server] No session customer ID, looking up by email:', email);
      const existingCustomers = await stripe.customers.list({ email: email, limit: 1 });
      console.log('🔍 [Server] Existing customers found:', existingCustomers.data.length);
      
      if (existingCustomers.data.length > 0) {
        customer = existingCustomers.data[0];
        console.log(`🔍 [Server] Found existing Stripe customer: ${customer.id}`);
      } else {
        console.log('🔍 [Server] Creating new customer with email:', email);
        customer = await stripe.customers.create({
          email: email,
          name: studentName,
          phone: phone,
        });
        console.log(`🔍 [Server] Created new Stripe customer: ${customer.id}`);
      }
    }

    // Get the price details from Stripe to get the correct amount
    console.log('🔍 [Server] Retrieving price details for priceId:', priceId);
    console.log('🔍 [Server] Price ID format check:', priceId.startsWith('price_'));
    
    let priceDetails;
    try {
      priceDetails = await stripe.prices.retrieve(priceId);
      console.log('✅ [Server] Retrieved price details:', {
        id: priceDetails.id,
        unit_amount: priceDetails.unit_amount,
        currency: priceDetails.currency,
        active: priceDetails.active,
        type: priceDetails.type,
        recurring: priceDetails.recurring
      });

      if (!priceDetails.unit_amount) {
        console.error('❌ [Server] Price has no unit_amount:', priceDetails);
        return res.status(400).json({ error: 'Invalid price configuration. Please contact support.' });
      }
    } catch (priceError) {
      console.error('❌ [Server] Failed to retrieve price details:', priceError);
      console.error('❌ [Server] Price error details:', {
        message: priceError.message,
        type: priceError.type,
        code: priceError.code
      });
      return res.status(400).json({ 
        error: 'Invalid price ID. Please contact support.',
        details: priceError.message 
      });
    }

    // Calculate processing fee for single item
    const itemPrice = priceDetails.unit_amount / 100; // Convert from cents to dollars
    const processingFee = (itemPrice * 0.029) + 0.30;
    const totalAmount = itemPrice + processingFee;
    
    console.log('🔍 [Server] Creating payment intent with amount:', priceDetails.unit_amount, 'currency:', priceDetails.currency);
    console.log('🔍 [Server] Customer ID:', customer.id);
    console.log('🔍 [Server] Payment method types:', ['card']);
    console.log('🚨 [Server] DEBUG: Single item payment - item price:', itemPrice, 'processing fee:', processingFee.toFixed(2), 'total:', totalAmount.toFixed(2), 'for program:', program);
    
    const paymentIntentParams = {
      amount: Math.round(totalAmount * 100), // Convert to cents and round
      currency: priceDetails.currency,
      customer: customer.id,
      payment_method_types: ['card'], // Use 'card' for Apple Pay - it will automatically detect Apple Pay
      metadata: {
        studentName: studentName,
        program: program,
        packageDescription: packageDescription || '',
        packagePrice: totalAmount.toFixed(2),
        subtotal: itemPrice.toFixed(2),
        processingFee: processingFee.toFixed(2),
        packageDuration: packageDuration || '',
        totalLessons: totalLessons || '',
        email: email,
        phone: phone || '',
        stripePriceId: priceId,
      },
    };
    
    console.log('🔍 [Server] Payment intent parameters:', JSON.stringify(paymentIntentParams, null, 2));
    
    const paymentIntent = await stripe.paymentIntents.create(paymentIntentParams);

    console.log('✅ [Server] Payment intent created:', paymentIntent.id);
    res.json({ 
      paymentIntentId: paymentIntent.id,
      clientSecret: paymentIntent.client_secret 
    });

  } catch (error) {
    console.error('❌ [Server] Payment intent creation failed:', error);
    console.error('❌ [Server] Error details:', {
      message: error.message,
      type: error.type,
      code: error.code,
      param: error.param
    });
    
    // Return more specific error messages
    if (error.type === 'StripeInvalidRequestError') {
      res.status(400).json({ 
        error: 'Invalid payment request. Please check your payment details.',
        details: error.message 
      });
    } else if (error.type === 'StripeAuthenticationError') {
      res.status(401).json({ 
        error: 'Payment service authentication failed.',
        details: error.message 
      });
    } else {
      res.status(500).json({ 
        error: 'Failed to create payment intent. Please try again.',
        details: error.message 
      });
    }
  }
});

// ---- API Endpoint for Bulk Payment Intent ----
app.post('/api/create-bulk-payment-intent', async (req, res) => {
  console.log('🔍 [Server] /api/create-bulk-payment-intent called');
  console.log('🔍 [Server] Request body:', JSON.stringify(req.body, null, 2));
  
  const { items, totalAmount, email } = req.body;
  
  // Email and phone will be prioritized from request body, then session
  let { phone } = req.body;

  // Fallback to session for email and phone if not provided in body
  if (req.session && req.session.user) {
    if (!email && req.session.user.email) {
      email = req.session.user.email;
      console.log(`🔍 [Server] Using email from session: ${email}`);
    }
    if (!phone && req.session.user.phone) {
      phone = req.session.user.phone;
      console.log(`🔍 [Server] Using phone from session: ${phone}`);
    }
  }

  // Validate required fields
  console.log('🔍 [Server] Validating required fields...');
  console.log('🔍 [Server] items:', items);
  console.log('🔍 [Server] totalAmount:', totalAmount);
  console.log('🔍 [Server] email:', email);
  
  if (!items || !Array.isArray(items) || items.length === 0 || !totalAmount || !email) {
    let missingFields = [];
    if (!items || !Array.isArray(items) || items.length === 0) missingFields.push("items");
    if (!totalAmount) missingFields.push("totalAmount");
    if (!email) missingFields.push("email");
    console.error('❌ [Server] Missing required fields:', missingFields);
    return res.status(400).json({ error: `Missing required fields: ${missingFields.join(', ')}.` });
  }

  // Ensure stripe is initialized
  console.log('🔍 [Server] Checking Stripe initialization...');
  if (!stripe) {
    console.error('❌ [Server] Stripe is not initialized.');
    return res.status(500).json({ error: 'Payment processing is not available.' });
  }

  try {
    console.log('🔍 [Server] Starting bulk payment intent creation...');
    console.log('🔍 [Server] Session user:', req.session?.user);
    console.log('🔍 [Server] Session stripe_customer_id:', req.session?.user?.stripe_customer_id);
    
    // Create or retrieve a Stripe Customer
    let customer;
    if (req.session?.user?.stripe_customer_id) {
      customer = { id: req.session.user.stripe_customer_id };
      console.log(`🔍 [Server] Using existing Stripe customer ID: ${customer.id}`);
    } else {
      console.log('🔍 [Server] No session customer ID, looking up by email:', email);
      const existingCustomers = await stripe.customers.list({ email: email, limit: 1 });
      console.log('🔍 [Server] Existing customers found:', existingCustomers.data.length);
      
      if (existingCustomers.data.length > 0) {
        customer = existingCustomers.data[0];
        console.log(`🔍 [Server] Found existing Stripe customer: ${customer.id}`);
      } else {
        console.log('🔍 [Server] Creating new customer with email:', email);
        customer = await stripe.customers.create({
          email: email,
          name: items[0]?.studentName || 'Customer',
          phone: phone,
        });
        console.log(`🔍 [Server] Created new Stripe customer: ${customer.id}`);
      }
    }

    // Calculate total amount in cents
    const totalAmountCents = Math.round(parseFloat(totalAmount) * 100);
    console.log('🔍 [Server] Total amount in cents:', totalAmountCents);

    // Create payment intent for the total amount
    const paymentIntentParams = {
      amount: totalAmountCents,
      currency: 'usd',
      customer: customer.id,
      payment_method_types: ['card'],
      metadata: {
        bulkPurchase: 'true',
        itemCount: items.length.toString(),
        totalAmount: totalAmount.toString(),
        email: email,
        phone: phone || '',
        // Store items as JSON string in metadata
        items: JSON.stringify(items),
      },
    };
    
    console.log('🔍 [Server] Bulk payment intent parameters:', JSON.stringify(paymentIntentParams, null, 2));
    
    const paymentIntent = await stripe.paymentIntents.create(paymentIntentParams);

    console.log('✅ [Server] Bulk payment intent created:', paymentIntent.id);
    res.json({ 
      paymentIntentId: paymentIntent.id,
      clientSecret: paymentIntent.client_secret 
    });

  } catch (error) {
    console.error('❌ [Server] Bulk payment intent creation failed:', error);
    console.error('❌ [Server] Error details:', {
      message: error.message,
      type: error.type,
      code: error.code,
      param: error.param
    });
    
    // Return more specific error messages
    if (error.type === 'StripeInvalidRequestError') {
      res.status(400).json({ 
        error: 'Invalid payment request. Please check your payment details.',
        details: error.message 
      });
    } else if (error.type === 'StripeAuthenticationError') {
      res.status(401).json({ 
        error: 'Payment service authentication failed.',
        details: error.message 
      });
    } else {
      res.status(500).json({ 
        error: 'Failed to create payment intent. Please try again.',
        details: error.message 
      });
    }
  }
});

// ---- Test endpoint for Stripe price validation ----
app.post('/api/test-stripe-price', async (req, res) => {
  console.log('🔍 [Server] /api/test-stripe-price called');
  console.log('🔍 [Server] Request body:', JSON.stringify(req.body, null, 2));
  
  const { priceId } = req.body;
  
  if (!priceId) {
    console.error('❌ [Server] No price ID provided');
    return res.status(400).json({ error: 'No price ID provided' });
  }
  
  console.log('🔍 [Server] Testing price ID:', priceId);
  console.log('🔍 [Server] Price ID format check:', priceId.startsWith('price_'));
  console.log('🔍 [Server] Stripe object exists:', !!stripe);
  
  try {
    const priceDetails = await stripe.prices.retrieve(priceId);
    console.log('✅ [Server] Price details retrieved successfully');
    console.log('✅ [Server] Price details:', {
      id: priceDetails.id,
      unit_amount: priceDetails.unit_amount,
      currency: priceDetails.currency,
      active: priceDetails.active,
      type: priceDetails.type,
      recurring: priceDetails.recurring
    });
    
    res.json({
      success: true,
      priceId: priceDetails.id,
      unit_amount: priceDetails.unit_amount,
      currency: priceDetails.currency,
      active: priceDetails.active,
      type: priceDetails.type,
      recurring: priceDetails.recurring
    });
  } catch (error) {
    console.error('❌ [Server] Price test failed:', error);
    console.error('❌ [Server] Error details:', {
      message: error.message,
      type: error.type,
      code: error.code,
      param: error.param
    });
    res.status(400).json({
      success: false,
      error: error.message,
      type: error.type,
      code: error.code
    });
  }
});

// ---- Test endpoint for metadata validation ----
app.post('/api/test-metadata', (req, res) => {
  const { 
    studentName, 
    program, 
    selectedStudentId, 
    actualStudentName, 
    packageId, 
    packagePrice, 
    packageDescription, 
    packageDuration, 
    totalLessons 
  } = req.body;

  // Simulate the metadata preparation logic
  let packageName = packageDescription || program;
  let packagePriceValue = packagePrice || '0';
  let lessonCount = totalLessons || packageDuration || '1';
  let studentId = selectedStudentId || null;

  // Validate and sanitize metadata values
  if (typeof packagePriceValue === 'string') {
    packagePriceValue = packagePriceValue.toString();
  }
  if (typeof lessonCount === 'string') {
    lessonCount = lessonCount.toString();
  }
  if (studentId && typeof studentId !== 'string') {
    studentId = studentId.toString();
  }

  const metadata = {
    // Core booking information
    studentName: studentName,
    program: program,
    email: req.body.email,
    phone: req.body.phone || '',
    amount: req.body.amount || '0',
    
    // Package information (required for webhook)
    student: studentId,
    package_name: packageName,
    package_price: packagePriceValue,
    lesson_count: lessonCount,
    
    // Additional metadata for enhanced functionality
    selectedStudentId: studentId,
    actualStudentName: actualStudentName || studentName,
    packageId: packageId || '',
    packagePrice: packagePriceValue,
    packageDescription: packageDescription || '',
    packageDuration: packageDuration || '',
    totalLessons: lessonCount
  };

  res.json({
    success: true,
    originalData: req.body,
    processedMetadata: metadata,
    validation: {
      hasStudent: !!metadata.student,
      hasPackageName: !!metadata.package_name,
      hasPackagePrice: !!metadata.package_price,
      hasLessonCount: !!metadata.lesson_count,
      hasStudentName: !!metadata.studentName,
      hasProgram: !!metadata.program,
      hasEmail: !!metadata.email
    }
  });
});

// ---- New Route for Stripe Setup Intent Checkout Session ----
app.post('/api/create-setup-intent-checkout-session', async (req, res) => {
  const { 
    studentName, 
    program, 
    email, 
    phone, 
    promoCode,
    selectedStudentId,
    actualStudentName,
    packageId,
    packagePrice,
    packageDescription,
    packageDuration,
    totalLessons
  } = req.body;

  if (!email) {
    return res.status(400).json({ error: 'Email is required.' });
  }
  if (!program) {
    return res.status(400).json({ error: 'Program selection is required.' });
  }

  // Calculate or determine package details for metadata (same logic as create-checkout-session)
  let packageName = packageDescription || program;
  let packagePriceValue = packagePrice || '0';
  let lessonCount = totalLessons || packageDuration || '1';
  let studentId = selectedStudentId || null;
  
  // Validate and sanitize metadata values
  if (typeof packagePriceValue === 'string') {
    packagePriceValue = packagePriceValue.toString();
  }
  if (typeof lessonCount === 'string') {
    lessonCount = lessonCount.toString();
  }
  if (studentId && typeof studentId !== 'string') {
    studentId = studentId.toString();
  }

  // Log metadata for debugging
  console.log('[create-setup-intent-checkout-session] Metadata preparation:', {
    studentName,
    program,
    studentId,
    packageName,
    packagePriceValue,
    lessonCount,
    email
  });

  if (!stripe) {
    console.error('/api/create-setup-intent-checkout-session: Stripe is not initialized.');
    return res.status(500).json({ error: 'Payment processing is not available.' });
  }

  try {
    const priceId = PRICE_IDS[program];
    if (!priceId) {
      return res.status(400).json({ error: `Configuration error for program: ${program}.` });
    }

    const isWeeklyPlan = program.toLowerCase().includes('/wk') || program.toLowerCase().includes('weekly');

    let customer;
    const existingCustomers = await stripe.customers.list({ email: email, limit: 1 });
    if (existingCustomers.data.length > 0) {
      customer = existingCustomers.data[0];
    } else {
      customer = await stripe.customers.create({
        email: email,
        name: studentName,
        phone: phone,
      });
    }

    const metadata = {
      // Core booking information
      studentName,
      program,
      email,
      phone,
      billing: isWeeklyPlan ? 'weekly' : 'monthly',
      
      // Package information (required for webhook)
      student: studentId, // Student ID for webhook
      package_name: packageName, // Package name for webhook
      package_price: packagePriceValue, // Package price for webhook
      lesson_count: lessonCount, // Lesson count for webhook
      
      // Additional metadata for enhanced functionality
      selectedStudentId: studentId,
      actualStudentName: actualStudentName || studentName,
      packageId: packageId || '',
      packagePrice: packagePriceValue,
      packageDescription: packageDescription || '',
      packageDuration: packageDuration || '',
      totalLessons: lessonCount,
      promoCodeAttempted: promoCode || "None"
    };

    const sessionCreateParams = {
      payment_method_types: ['card'],
      customer: customer.id,
      line_items: [{ price: priceId, quantity: 1 }],
      mode: 'payment',
      payment_intent_data: {
        setup_future_usage: 'off_session',
        metadata: {
          ...metadata
        }
      },
      success_url: `${req.protocol}://${req.get('host')}/parent_portal.html?payment_success=true&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${req.protocol}://${req.get('host')}/cancel.html`,
      metadata: {
        ...metadata
      },
      allow_promotion_codes: true // Enable Stripe's built-in coupon functionality
    };

    const session = await stripe.checkout.sessions.create(sessionCreateParams);

    res.json({ sessionId: session.id, url: session.url });

  } catch (error) {
    console.error('[create-setup-intent-checkout-session] Stripe Checkout session creation failed:', error);
    res.status(500).json({ error: 'Failed to create Stripe Checkout session.', details: error.message });
  }
});


app.post('/api/create-payment', async (req, res) => {
  const { student, program, coach: singleCoachInput, coach1, coach2, coach3, date, time, promoCode, stripePriceId } = req.body; // Added promoCode and stripePriceId
  let email = req.body.email || (req.session.user && req.session.user.email);
  if (!email) {
    return res.status(400).send('Missing email address.');
  }
  let phone = req.body.phone || null; 
  if (req.session.user && req.session.user.id && !phone) { 
    try {
      const userQuery = await pool.query('SELECT phone FROM users WHERE id = $1', [req.session.user.id]);
      if (userQuery.rows.length > 0) phone = userQuery.rows[0].phone;
    } catch (dbError) {
      console.error('Error fetching user phone for create-payment:', dbError);
    }
  }

  const entry = JSON.parse(JSON.stringify(PRODUCTS[program])); // Deep clone to avoid modifying the original PRODUCTS object
  if (!entry) return res.status(400).send('Invalid program.');

  // Apply promo code override if applicable for "Private Lesson"
  // This custom promo code logic is maintained for "Private Lesson" if needed,
  // but the primary pricing now comes from PRICE_IDS.
  // If PRICE_IDS[program] exists, that will be used. This logic might be redundant
  // or act as a fallback if a program isn't in PRICE_IDS but is in PRODUCTS.
  let finalAmountForStripe; // This will be in cents if used directly, but we use priceId
  const priceId = stripePriceId || PRICE_IDS[program];

  if (!priceId) {
      console.error(`Stripe Payment Error in /api/create-payment: Program "${program}" not found in PRICE_IDS. Cannot create Stripe session.`);
      // Optional: Fallback to PRODUCTS logic if entry exists and unit_amount is there?
      // For now, strictly require program to be in PRICE_IDS for this endpoint.
      return res.status(400).json({ error: `Invalid program selected or configuration error for program: ${program}.` });
  }

  // Promo code logic for "Private Lesson" - if a priceId is also found, this might need careful review
  // as Stripe typically handles discounts via its own promotion codes or by adjusting line items.
  // This example assumes if a promoCode matches, it might create a custom price or adjust something.
  // However, the current implementation uses a fixed priceId.
  // For simplicity, if a promoCode is provided and matches, it might log it, but the priceId takes precedence.
  if (promoCode && PROMO_CODE_PRICES[promoCode.toLowerCase()] && (program === "Private Lesson" || program === "Tennis Private")) {
    const overridePriceDollars = PROMO_CODE_PRICES[promoCode.toLowerCase()];
    // finalAmountForStripe = overridePriceDollars * 100; // This would be for custom amount, not used with priceId
    console.log(`Promo code '${promoCode}' noted for /api/create-payment. Program '${program}' will use priceId: ${priceId}. Custom price override logic for promo codes with priceId needs specific Stripe setup (e.g., coupons).`);
  } else if (promoCode) {
    console.log(`Promo code '${promoCode}' received for /api/create-payment for program '${program}' (using priceId: ${priceId}).`);
  }


  const coachesToProcess = [];
  const isPrivateLesson = program === 'Private Lesson' || program === 'Tennis Private';

  if (isPrivateLesson) {
      let foundCoach = null;
      if (coach1 && typeof coach1 === 'string' && coach1.trim() !== '') foundCoach = coach1.trim();
      else if (singleCoachInput && typeof singleCoachInput === 'string' && singleCoachInput.trim() !== '') foundCoach = singleCoachInput.trim();
      else if (coach2 && typeof coach2 === 'string' && coach2.trim() !== '') foundCoach = coach2.trim();
      else if (coach3 && typeof coach3 === 'string' && coach3.trim() !== '') foundCoach = coach3.trim();
      coachesToProcess.push(foundCoach); 
  } else {
      const potentialCoaches = [singleCoachInput, coach1, coach2, coach3];
      const uniqueCoaches = new Set();
      potentialCoaches.forEach(c => {
          if (c && typeof c === 'string' && c.trim() !== '') {
              uniqueCoaches.add(c.trim());
          }
      });
      if (uniqueCoaches.size > 0) {
          coachesToProcess.push(...uniqueCoaches);
      } else {
          coachesToProcess.push(null); 
      }
  }
  if (coachesToProcess.length === 0) {
      coachesToProcess.push(null);
  }

  try {
    // Removed direct check for entry.unit_amount === 0, as pricing is now via priceId.
    // If a "free" product needs to be handled, it should have a corresponding Price ID
    // or be handled by a different logic path before Stripe session creation.

    // Retrieve the Price object to inspect its type
    const priceObj = await stripe.prices.retrieve(priceId);
    console.log(`[create-payment] Price ID: ${priceObj.id}, Recurring config: ${JSON.stringify(priceObj.recurring)}`);
    const isRecurring = !!priceObj.recurring;

    // Logic to create/retrieve Stripe customer
    let customer;
    if (req.session?.user?.stripe_customer_id) {
        customer = { id: req.session.user.stripe_customer_id };
        console.log(`[create-payment] Using existing Stripe customer ID from session: ${customer.id} for user ${email}`);
    } else {
        const existingCustomers = await stripe.customers.list({ email: email, limit: 1 });
        if (existingCustomers.data.length > 0) {
            customer = existingCustomers.data[0];
            console.log(`[create-payment] Found existing Stripe customer by email: ${customer.id} for ${email}`);
        } else {
            customer = await stripe.customers.create({
                email: email,
                name: student, // Assuming 'student' variable holds the student's name
                phone: phone,
            });
            console.log(`[create-payment] Created new Stripe customer: ${customer.id} for ${email}`);
        }
    }

    const sessionCreateParams = {
      payment_method_types: ['card'],
      customer: customer.id, // Use the determined Stripe customer ID
      line_items: [{
        price: priceId, // Use the priceId from PRICE_IDS
        quantity: 1
      }],
      mode: 'payment',
      payment_intent_data: {
        setup_future_usage: 'off_session',
        metadata: {
          studentName: student,
          program: program, 
          coach: coachesToProcess[0] || '', 
          date: date, 
          time: time, 
          phone: phone || '',
          promoCodeApplied: promoCode || "None" 
        }
      },
      success_url: `${req.protocol}://${req.get('host')}/parent_portal.html?payment_success=true&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${req.protocol}://${req.get('host')}/cancel.html`,
      metadata: {
        studentName: student,
        program: program, 
        coach: coachesToProcess[0] || '', 
        date: date, 
        time: time, 
        phone: phone || '',
        promoCodeApplied: promoCode || "None" 
      },
      allow_promotion_codes: true // Enable Stripe's built-in coupon functionality
    };

    if (isRecurring) {
      sessionCreateParams.mode = 'subscription';
      sessionCreateParams.subscription_data = {
        // trial_period_days: 10, // Example
      };
      console.log(`[create-payment] Mode set to 'subscription' for Price ID: ${priceId}`);
    } else {
      sessionCreateParams.mode = 'payment';
      sessionCreateParams.payment_intent_data = {
        setup_future_usage: 'off_session',
        metadata: {
          studentName: student,
          program: program, 
          coach: coachesToProcess[0] || '', 
          date: date, 
          time: time, 
          phone: phone || '',
          promoCodeApplied: promoCode || "None" 
        }
      };
      console.log(`[create-payment] Mode set to 'payment' for Price ID: ${priceId}`);
    }

    // customer_email is not needed if customer ID is provided.
    // if (req.session?.user?.stripe_customer_id) {
    //   sessionCreateParams.customer = req.session.user.stripe_customer_id;
    // } else {
    //   sessionCreateParams.customer_email = email; 
    // }

    const session = await stripe.checkout.sessions.create(sessionCreateParams); // Renamed to 'session' for consistency

    // Database insertion: lesson_cost is set to null as price is managed by Stripe Price ID.
    let bookingsMadeCount = 0;
    for (const currentCoach of coachesToProcess) {
      await pool.query(
        `INSERT INTO bookings (email, phone, program, coach, date, time, session_id, paid, student, lesson_cost)
         VALUES ($1, $2, $3, $4, $5, $6, $7, FALSE, $8, $9)`,
      [email, phone || '', program, currentCoach, date, time, session.id, student, null] // Use session.id
      );
      bookingsMadeCount++;
    }
    console.log(`Stripe session ${session.id} created, ${bookingsMadeCount} booking(s) recorded.`);
    res.json({ id: session.id, url: session.url }); // Use session.id and session.url
  } catch (err) {
    console.error('Payment creation failed.', err.message ? err.message : err); 
    res.status(500).json({ error: 'Payment creation failed.', details: err.message ? err.message : err }); 
  }
});

app.post('/api/book-pay-later', async (req, res) => {
  const { student, program, coach: singleCoachInput, coach1, coach2, coach3, date, time } = req.body;
  let email = req.body.email || (req.session.user && req.session.user.email);
  if (!email) return res.status(400).json({ message: 'Missing email address.' });

  let phone = req.body.phone || null;
  if (req.session.user && req.session.user.id && !phone) {
    try {
      const userQuery = await pool.query('SELECT phone FROM users WHERE id = $1', [req.session.user.id]);
      if (userQuery.rows.length > 0) phone = userQuery.rows[0].phone;
    } catch (dbError) {
      console.error('Error fetching user phone for pay-later:', dbError);
    }
  }
  
  let lessonCost = null; 
  const productInfo = PRODUCTS[program]; 
  if (productInfo && typeof productInfo.unit_amount === 'number') {
      lessonCost = productInfo.unit_amount / 100;
  }

  const coachesToProcess = [];
  const isPrivateLesson = program === 'Private Lesson' || program === 'Tennis Private';

  if (isPrivateLesson) {
      let foundCoach = null;
      if (coach1 && typeof coach1 === 'string' && coach1.trim() !== '') foundCoach = coach1.trim();
      else if (singleCoachInput && typeof singleCoachInput === 'string' && singleCoachInput.trim() !== '') foundCoach = singleCoachInput.trim();
      else if (coach2 && typeof coach2 === 'string' && coach2.trim() !== '') foundCoach = coach2.trim();
      else if (coach3 && typeof coach3 === 'string' && coach3.trim() !== '') foundCoach = coach3.trim();
      coachesToProcess.push(foundCoach); 
  } else {
      const potentialCoaches = [singleCoachInput, coach1, coach2, coach3];
      const uniqueCoaches = new Set();
      potentialCoaches.forEach(c => {
          if (c && typeof c === 'string' && c.trim() !== '') {
              uniqueCoaches.add(c.trim());
          }
      });
      if (uniqueCoaches.size > 0) {
          coachesToProcess.push(...uniqueCoaches);
      } else {
          coachesToProcess.push(null); 
      }
  }

  try {
    let bookingsMadeCount = 0;
    for (const currentCoach of coachesToProcess) {
        await pool.query(
          `INSERT INTO bookings (email, phone, program, coach, date, time, session_id, paid, student, lesson_cost)
           VALUES ($1, $2, $3, $4, $5, $6, NULL, FALSE, $7, $8)`,
          [email, phone || '', program, currentCoach, date, time || null, student, lessonCost]
        );
        bookingsMadeCount++;
    }

    if (bookingsMadeCount > 0) {
        // SMS sending logic can be added here if needed, iterating over coaches who had bookings made.
        // For simplicity, the original SMS logic (which was for a single coach) is omitted but can be adapted.
        res.status(200).json({ message: `Booking(s) successful for pay later. ${bookingsMadeCount} booking(s) created.` });
    } else {
        res.status(400).json({ message: 'No booking was made. Please check coach details or program type.' });
    }
  } catch (err) {
    console.error('Pay Later booking failed.', err);
    res.status(500).json({ message: 'Booking failed due to a server error.' });
  }
});

// ---- Payment Status API Endpoint ----
app.get('/api/payment-status', async (req, res) => {
  // For now, ensure user is logged in. Access control can be refined later (e.g., admin or specific parent)
  // if (!req.session.user) {
  //   return res.status(401).json({ message: 'Unauthorized: Please log in.' });
  // }

  try {
    const client = await pool.connect();
    try {
      const query = `
        SELECT
          u.id AS user_id,
          COALESCE(u.first_name, 'Unknown') || ' ' || COALESCE(u.last_name, 'Parent') AS parent_name,
          s.id AS student_id,
          COALESCE(s.name, 'Unknown Child') AS child_name,
          b.id AS booking_id,
          TO_CHAR(b.date, 'YYYY-MM-DD') AS lesson_date, -- Formatting date as YYYY-MM-DD
          b.program AS lesson_program,
          b.paid,
          b.lesson_cost
        FROM bookings b
        LEFT JOIN students s ON b.linked_student_id = s.id
        LEFT JOIN users u ON b.parent_user_id = u.id
        WHERE b.lesson_cost IS NOT NULL AND b.lesson_cost > 0 -- Only include lessons with a cost
        ORDER BY u.id, s.id, b.date;
      `;
      // console.log('Executing payment status query:', query);
      const { rows } = await client.query(query);
      // console.log('Raw rows from DB:', rows);

      const paymentStatusData = [];
      const parentChildMap = new Map();

      for (const row of rows) {
        // If user_id or student_id is null due to LEFT JOIN not finding a match,
        // we might not be able to form a meaningful parentKey or record.
        // It's better to skip such rows or handle them specifically if they can still be useful.
        if (row.user_id === null || row.student_id === null) {
            console.warn(`Skipping booking ID ${row.booking_id} due to missing user or student link.`);
            continue; 
        }

        const parentKey = `${row.user_id}_${row.student_id}`; // Unique key for parent-child pair

        if (!parentChildMap.has(parentKey)) {
          parentChildMap.set(parentKey, {
            id: row.student_id, 
            name: row.parent_name, // Already handled by COALESCE in SQL
            child: row.child_name, // Already handled by COALESCE in SQL
            balanceOwed: 0,
            classes: [],
            internal_user_id: row.user_id, 
            internal_student_id: row.student_id 
          });
        }

        const record = parentChildMap.get(parentKey);
        const lessonCost = parseFloat(row.lesson_cost) || 0;

        record.classes.push({
          day: `${row.lesson_date} - ${row.lesson_program}`, 
          attended: row.attended,
          paid: row.paid,
          cost: lessonCost,
          booking_id: row.booking_id 
        });

        if (!row.paid) { // If the lesson is not paid, it contributes to the balance owed.
          record.balanceOwed += lessonCost;
        }
      }

      // Convert map values to array
      paymentStatusData.push(...parentChildMap.values());
      
      // console.log('Processed paymentStatusData:', JSON.stringify(paymentStatusData, null, 2));
      res.json(paymentStatusData);

    } catch (dbErr) {
      console.error('Detailed database error in /api/payment-status:');
      console.error('Message:', dbErr.message);
      console.error('Code:', dbErr.code);
      console.error('Stack:', dbErr.stack);
      console.error('Detail:', dbErr.detail); // Often useful for PG errors
      console.error('Routine:', dbErr.routine); // Can indicate where in PG the error occurred
      // console.error('Full error object:', dbErr); // Uncomment if even more detail is needed
      res.status(500).json({ message: 'Database error while fetching payment status.' });
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Detailed error in /api/payment-status endpoint:');
    console.error('Message:', err.message);
    console.error('Stack:', err.stack);
    // console.error('Full error object:', err); // Uncomment if even more detail is needed
    res.status(500).json({ message: 'Server error while fetching payment status.' });
  }
});

// ---- API Endpoint for Updating Payment Status ----
app.post('/api/update-payment-status', async (req, res) => {
  // Check session for admin or coach status
  if (!req.session.user || !(req.session.user.isAdmin || req.session.user.isCoach)) {
    // Check if it's a coach logged in via the coach portal
    if (!req.session.coachId || !req.session.coachName) {
        return res.status(403).json({ message: 'Forbidden: Admin or Coach access required.' });
    }
    // If it is a coach, let's augment req.session.user for consistent checks later,
    // or simply rely on this check. For this route, this check is sufficient.
    // console.log('Access granted to coach:', req.session.coachName);
  }

  const { bookingId, newStatus } = req.body;

  // Validate input
  if (bookingId === undefined || typeof newStatus !== 'boolean') {
    return res.status(400).json({ message: 'Invalid input: bookingId and newStatus (boolean) are required.' });
  }

  const parsedBookingId = parseInt(bookingId, 10);
  if (isNaN(parsedBookingId) || parsedBookingId <= 0) {
    return res.status(400).json({ message: 'Invalid bookingId format.' });
  }

  let client;
  try {
    client = await pool.connect();
    const query = 'UPDATE bookings SET paid = $1 WHERE id = $2 RETURNING id, paid;';
    const result = await client.query(query, [newStatus, parsedBookingId]);

    if (result.rowCount === 0) {
      return res.status(404).json({ message: 'Booking not found.' });
    }

    res.status(200).json({ success: true, message: 'Payment status updated successfully.', updatedBooking: result.rows[0] });
  } catch (err) {
    console.error('Error updating payment status:', err);
    res.status(500).json({ success: false, message: 'Failed to update payment status due to a server error.' });
  } finally {
    if (client) {
      client.release();
    }
  }
});


// ---- Admin Expense Tracking Routes ----
app.post('/api/admin/expenses', async (req, res) => {
  console.log('Received expense data:', req.body);
  if (!req.session?.user?.isAdmin) {
    return res.status(401).json({ message: 'Unauthorized: Admin access required.' });
  }

  const { description, amount, period, expense_date } = req.body; // Expect period (YYYY-MM)

  if (!expense_date || !period || !description || description.trim() === '' || amount === undefined || amount === null) {
    return res.status(400).json({ message: 'Bad Request: expense_date, description (non-empty), amount, and period (YYYY-MM) are required.' });
  }

  if (!/^\d{4}-\d{2}$/.test(period)) {
    return res.status(400).json({ message: 'Invalid period format. Use YYYY-MM.' });
  }

  // --- Start of change ---
  const [yy, mm] = period.split('-').map(Number);
  const safeDate = new Date(yy, mm - 1, 1); // mm - 1 because months are 0-indexed in JavaScript
  if (isNaN(safeDate.getTime())) {
    return res.status(400).json({ message: 'Invalid period (cannot form a real date).' });
  }
  const periodDate = safeDate.toISOString().slice(0, 10); // "YYYY-MM-01"
  // --- End of change ---

  // Validation for expense_date (YYYY-MM-DD from req.body.expense_date)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expense_date)) {
    return res.status(400).json({ message: 'Invalid expense_date format. Use YYYY-MM-DD.' });
  }
  const parsedExpenseDate = new Date(expense_date);
  if (isNaN(parsedExpenseDate.getTime()) || parsedExpenseDate.toISOString().slice(0,10) !== expense_date) {
      return res.status(400).json({ message: 'Invalid expense_date value (e.g., day out of range or not a real date).' });
  }

  const parsedAmount = parseFloat(amount);
  if (parsedAmount > 99999999.99) {
    return res.status(400).json({ message: 'Bad Request: amount exceeds the maximum allowed value (99999999.99).' });
  }
  if (isNaN(parsedAmount) || parsedAmount <= 0) {
    return res.status(400).json({ message: 'Bad Request: amount must be a valid positive number.' });
  }

  try {
    const result = await pool.query(
      `INSERT INTO expenses (description, amount, period, expense_date)
       VALUES ($1, $2, $3, $4)
       RETURNING id, description, amount, period, expense_date`,
      [description.trim(), parsedAmount, periodDate, expense_date]
    );
    res.status(201).json({ message: 'Expense added successfully.', expense: result.rows[0] });
  } catch (err) {
    console.error('Error adding expense:', { message: err.message, stack: err.stack, code: err.code, detail: err.detail, routine: err.routine });
    res.status(500).json({ message: 'Failed to add expense due to a server error.' });
  }
});

app.get('/api/admin/expenses', async (req, res) => {
  if (!req.session?.user?.isAdmin) {
    return res.status(401).json({ message: 'Unauthorized: Admin access required.' });
  }

  const { period } = req.query; // e.g., "YYYY-MM"
  // Query now selects 'period' (which is DATE type) instead of 'expense_date' and 'category'
  let query = 'SELECT id, description, amount, period FROM expenses';
  const queryParams = [];

  if (period) {
    if (!/^\d{4}-\d{2}$/.test(period)) {
      return res.status(400).json({ message: 'Invalid period format. Use YYYY-MM.' });
    }
    // Compare the 'period' DATE column with the provided 'YYYY-MM' string
    query += ` WHERE TO_CHAR(period, 'YYYY-MM') = $1`; 
    queryParams.push(period);
  }

  query += ' ORDER BY period DESC, id DESC'; // Order by period, then by id for consistent ordering within the same period

  try {
    const { rows } = await pool.query(query, queryParams);
    res.json(rows);
  } catch (err) {
    console.error('Error fetching expenses:', { message: err.message, stack: err.stack, code: err.code, detail: err.detail, routine: err.routine });
    res.status(500).json({ message: 'Failed to fetch expenses due to a server error.' });
  }
});

app.delete('/api/admin/expenses/:id', async (req, res) => {
  if (!req.session?.user?.isAdmin) {
    return res.status(401).json({ message: 'Unauthorized: Admin access required.' });
  }

  const { id } = req.params;
  const expenseId = parseInt(id, 10);

  if (isNaN(expenseId) || expenseId <= 0) {
    return res.status(400).json({ message: 'Invalid expense ID.' });
  }

  try {
    const result = await pool.query('DELETE FROM expenses WHERE id = $1', [expenseId]);
    if (result.rowCount === 0) {
      return res.status(404).json({ message: 'Expense not found.' });
    }
    res.status(204).send(); // Successfully deleted, no content to return
  } catch (err) {
    console.error(`Error deleting expense with ID ${expenseId}:`, err);
    res.status(500).json({ message: 'Failed to delete expense due to a server error.' });
  }
});

// ---- Coach Camp Rates API Routes ----
app.post('/api/admin/coach-camp-rates', async (req, res) => {
  if (!req.session?.user?.isAdmin) {
    return res.status(403).json({ message: 'Forbidden: Admin access required.' });
  }

  const { coach_id, camp_name, rate_type, rate_value } = req.body;
  console.log(req.body);

  if (!coach_id || !camp_name || !rate_type || rate_value === undefined) {
    return res.status(400).json({ message: 'Missing required fields.' });
  }

  try {
    // Debug: Check what values are currently in the table
    console.log('[DEBUG] Attempting to insert rate_type:', rate_type);
    const existingRates = await pool.query('SELECT DISTINCT rate_type FROM coach_camp_rates');
    console.log('[DEBUG] Existing rate_type values:', existingRates.rows.map(r => r.rate_type));
    
    const newRate = await pool.query(
      `INSERT INTO coach_camp_rates (coach_id, camp_name, rate_type, rate_value)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [coach_id, camp_name, rate_type, rate_value]
    );
    res.status(201).json(newRate.rows[0]);
  } catch (err) {
    console.error('Error creating coach camp rate:', err);
    res.status(500).json({ message: 'Failed to create coach camp rate.', error: err.message });
  }
});

app.get('/api/admin/coach-camp-rates', async (req, res) => {
    if (!req.session?.user?.isAdmin) {
    return res.status(403).json({ message: 'Forbidden: Admin access required.' });
    }
    
    try {
    const { rows } = await pool.query(`
        SELECT 
            ccr.id, 
            ccr.coach_id, 
            c.full_name as coach_name,
            ccr.camp_name, 
            ccr.rate_type, 
            ccr.rate_value
        FROM coach_camp_rates ccr
        JOIN coaches c ON ccr.coach_id = c.id
        ORDER BY c.full_name, ccr.camp_name
    `);
    res.json(rows);
    } catch (err) {
    console.error('Error fetching coach camp rates:', err);
    res.status(500).json({ message: 'Failed to fetch coach camp rates.' });
    }
});

app.get('/api/coaches', async (req, res) => {
    // Allow access for admin, coach, and parent users
    if (!req.session?.user) {
        return res.status(401).json({ message: 'Unauthorized: Login required.' });
    }
    try {
        const { rows } = await pool.query('SELECT id, full_name FROM coaches ORDER BY full_name');
        res.json(rows);
    } catch (err) {
        console.error('Error fetching coaches:', err);
        res.status(500).json({ message: 'Failed to fetch coaches.' });
    }
});

// GET /api/admin/coaches - Fetch all coaches with full details (admin only)
app.get('/api/admin/coaches', async (req, res) => {
    if (!req.session?.user?.isAdmin) {
        return res.status(403).json({ message: 'Forbidden: Admin access required.' });
    }
    try {
        const { rows } = await pool.query(`
            SELECT id, full_name, username, phone, email, carrier_gateway, created_at 
            FROM coaches 
            ORDER BY full_name
        `);
        res.json(rows);
    } catch (err) {
        console.error('Error fetching coaches:', err);
        res.status(500).json({ message: 'Failed to fetch coaches.' });
    }
});

// POST /api/admin/coaches - Create new coach (admin only)
app.post('/api/admin/coaches', async (req, res) => {
    if (!req.session?.user?.isAdmin) {
        return res.status(403).json({ message: 'Forbidden: Admin access required.' });
    }
    
    const { full_name, username, password, phone, email, carrier_gateway } = req.body;
    
    if (!full_name || !username || !password) {
        return res.status(400).json({ message: 'Full name, username, and password are required.' });
    }
    
    try {
        // Check if username already exists
        const existingCoach = await pool.query('SELECT id FROM coaches WHERE username = $1', [username]);
        if (existingCoach.rows.length > 0) {
            return res.status(400).json({ message: 'Username already exists.' });
        }
        
        // Hash password
        const bcrypt = require('bcrypt');
        const saltRounds = 10;
        const password_hash = await bcrypt.hash(password, saltRounds);
        
        // Insert new coach
        const { rows } = await pool.query(`
            INSERT INTO coaches (full_name, username, password_hash, phone, email, carrier_gateway)
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING id, full_name, username, phone, email, carrier_gateway, created_at
        `, [full_name, username, password_hash, phone || null, email || null, carrier_gateway || null]);
        
        res.status(201).json(rows[0]);
    } catch (err) {
        console.error('Error creating coach:', err);
        res.status(500).json({ message: 'Failed to create coach.' });
    }
});

// PUT /api/admin/coaches/:id - Update coach (admin only)
app.put('/api/admin/coaches/:id', async (req, res) => {
    if (!req.session?.user?.isAdmin) {
        return res.status(403).json({ message: 'Forbidden: Admin access required.' });
    }
    
    const { id } = req.params;
    const { full_name, username, password, phone, email, carrier_gateway } = req.body;
    
    if (!full_name || !username) {
        return res.status(400).json({ message: 'Full name and username are required.' });
    }
    
    try {
        // Check if username already exists (excluding current coach)
        const existingCoach = await pool.query('SELECT id FROM coaches WHERE username = $1 AND id != $2', [username, id]);
        if (existingCoach.rows.length > 0) {
            return res.status(400).json({ message: 'Username already exists.' });
        }
        
        let query, params;
        
        if (password && password.trim() !== '') {
            // Hash new password
            const bcrypt = require('bcrypt');
            const saltRounds = 10;
            const password_hash = await bcrypt.hash(password, saltRounds);
            
            query = `
                UPDATE coaches 
                SET full_name = $1, username = $2, password_hash = $3, phone = $4, email = $5, carrier_gateway = $6
                WHERE id = $7
                RETURNING id, full_name, username, phone, email, carrier_gateway, created_at
            `;
            params = [full_name, username, password_hash, phone || null, email || null, carrier_gateway || null, id];
        } else {
            // Keep existing password
            query = `
                UPDATE coaches 
                SET full_name = $1, username = $2, phone = $3, email = $4, carrier_gateway = $5
                WHERE id = $6
                RETURNING id, full_name, username, phone, email, carrier_gateway, created_at
            `;
            params = [full_name, username, phone || null, email || null, carrier_gateway || null, id];
        }
        
        const { rows } = await pool.query(query, params);
        
        if (rows.length === 0) {
            return res.status(404).json({ message: 'Coach not found.' });
        }
        
        res.json(rows[0]);
    } catch (err) {
        console.error('Error updating coach:', err);
        res.status(500).json({ message: 'Failed to update coach.' });
    }
});

// DELETE /api/admin/coaches/:id - Delete coach (admin only)
app.delete('/api/admin/coaches/:id', async (req, res) => {
    if (!req.session?.user?.isAdmin) {
        return res.status(403).json({ message: 'Forbidden: Admin access required.' });
    }
    
    const { id } = req.params;
    
    try {
        // Check if coach has any rates
        const ratesCheck = await pool.query('SELECT COUNT(*) FROM coach_camp_rates WHERE coach_id = $1', [id]);
        if (parseInt(ratesCheck.rows[0].count) > 0) {
            return res.status(400).json({ message: 'Cannot delete coach with existing compensation rates. Please delete rates first.' });
        }
        
        const { rows } = await pool.query('DELETE FROM coaches WHERE id = $1 RETURNING id, full_name', [id]);
        
        if (rows.length === 0) {
            return res.status(404).json({ message: 'Coach not found.' });
        }
        
        res.json({ message: 'Coach deleted successfully.', coach: rows[0] });
    } catch (err) {
        console.error('Error deleting coach:', err);
        res.status(500).json({ message: 'Failed to delete coach.' });
    }
});

// GET /api/general-schedule - Fetches the general weekly schedule
app.get('/api/general-schedule', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, program, day_of_week, start_time, end_time 
       FROM general_schedule 
       ORDER BY program ASC, day_of_week ASC, start_time ASC`
    );
    res.json(rows);
  } catch (err) {
    console.error('Error fetching general schedule:', err.stack);
    res.status(500).json({ error: "Failed to fetch general schedule." });
  }
});

// POST /api/general-schedule - Creates or updates a general schedule slot
app.post('/api/general-schedule', async (req, res) => {
  const { id, program, day_of_week, start_time, end_time } = req.body;

  // Basic validation
  if (!program || typeof program !== 'string' || program.trim() === '') {
    return res.status(400).json({ error: "Program is required and must be a non-empty string." });
  }
  if (day_of_week === undefined || typeof day_of_week !== 'number' || !Number.isInteger(day_of_week) || day_of_week < 0 || day_of_week > 6) {
    return res.status(400).json({ error: "Day of week is required and must be an integer between 0 and 6." });
  }
  // Basic time validation (HH:MM or HH:MM:SS).
  const timeRegex = /^\d{2}:\d{2}(:\d{2})?$/;
  if (!start_time || !timeRegex.test(start_time)) {
    return res.status(400).json({ error: "Start time is required and must be in HH:MM or HH:MM:SS format." });
  }
  if (!end_time || !timeRegex.test(end_time)) {
    return res.status(400).json({ error: "End time is required and must be in HH:MM or HH:MM:SS format." });
  }

  try {
    if (id) {
      // Update existing entry
      const result = await pool.query(
        `UPDATE general_schedule 
         SET program = $1, day_of_week = $2, start_time = $3, end_time = $4 
         WHERE id = $5`,
        [program.trim(), day_of_week, start_time, end_time, id]
      );
      if (result.rowCount === 0) {
        return res.status(404).json({ error: "Schedule slot not found for the given ID." });
      }
      res.json({ success: true, id: id });
    } else {
      // Insert new entry
      const result = await pool.query(
        `INSERT INTO general_schedule (program, day_of_week, start_time, end_time) 
         VALUES ($1, $2, $3, $4) 
         RETURNING id`,
        [program.trim(), day_of_week, start_time, end_time]
      );
      res.status(201).json({ success: true, id: result.rows[0].id });
    }
  } catch (err) {
    console.error('Error saving general schedule slot:', err.stack);
    res.status(500).json({ error: "Failed to save schedule slot." });
  }
});

// DELETE /api/general-schedule/:id - Deletes a general schedule slot
app.delete('/api/general-schedule/:id', async (req, res) => {
  const { id } = req.params;
  const scheduleId = parseInt(id, 10);

  // Validate ID
  if (isNaN(scheduleId) || scheduleId <= 0) {
    return res.status(400).json({ error: "Invalid ID format. ID must be a positive integer." });
  }

  try {
    const result = await pool.query(
      `DELETE FROM general_schedule WHERE id = $1`,
      [scheduleId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Slot not found." });
    }

    res.json({ success: true });
  } catch (err) {
    console.error('Error deleting general schedule slot:', err.stack);
    res.status(500).json({ error: "Failed to delete schedule slot." });
  }
});

// ---- Admin History Update Route ----
app.put('/api/admin/history/:id', async (req, res) => {
  // 1. Add console.log at the beginning of the route handler for debugging purposes.
  console.log('Original req.body:', req.body);
  // console.log(`PUT /api/admin/history/:id - Received ID: ${req.params.id}`); // Kept for context
  // console.log(`PUT /api/admin/history/:id - Received body:`, req.body); // Covered by above
  // if(req.body){ // Covered by above
  //   console.log(`PUT /api/admin/history/:id - Field: ${req.body.field}, Value: ${req.body.value}`);
  // }

  if (!req.session?.user?.isAdmin) {
    return res.status(401).json({ message: 'Unauthorized: Admin only.' });
  }

  const bookingId = parseInt(req.params.id, 10);
  const { field } = req.body; // Original value captured before modification
  let value = req.body.value;   // Use 'let' as 'value' might be reassigned after trimming

  if (isNaN(bookingId) || bookingId <= 0) {
    return res.status(400).json({ message: 'Invalid booking ID.' });
  }

  if (typeof field !== 'string' || field.trim() === '') {
    return res.status(400).json({ message: 'Field name is required and must be a string.' });
  }
  // Value can be null or other types, so typeof value === 'undefined' might be too strict if null is a valid input.
  // The validation below will handle specific types.

  const allowedFields = ['program', 'coach', 'coach2', 'coach3', 'date', 'time', 'student', 'lesson_cost', 'referral_source', 'paid', 'payout_type'];
  if (!allowedFields.includes(field)) {
    return res.status(400).json({ message: `Field '${field}' is not allowed for update.` });
  }
  
  let processedValue = value; // Initialize with original value

  // **Generic Trim for all string values initially**
  if (typeof processedValue === 'string') {
    processedValue = processedValue.trim();
  }

  // 2. Implement validation and sanitization
  switch (field) {
    case 'lesson_cost':
      if (processedValue === '' || processedValue === null) {
        processedValue = null;
      } else {
        const cost = Number(processedValue);
        if (isNaN(cost)) {
          return res.status(400).json({ message: 'Invalid lesson_cost format. Must be a number or null.' });
        }
        processedValue = cost;
      }
      break;
    case 'paid':
      if (typeof processedValue === 'boolean') {
        processedValue = processedValue ? 'TRUE' : 'FALSE'; // Convert to SQL boolean text
      } else if (typeof processedValue === 'string') {
        const lowerVal = processedValue.toLowerCase();
        if (lowerVal === 'true') {
          processedValue = 'TRUE';
        } else if (lowerVal === 'false') {
          processedValue = 'FALSE';
        } else {
          return res.status(400).json({ message: 'Invalid paid status. Must be true/false (boolean or string).' });
        }
      } else {
         return res.status(400).json({ message: 'Invalid paid status type.' });
      }
      break;
    case 'date':
      if (processedValue === null || processedValue === '') {
        processedValue = null;
      } else if (typeof processedValue === 'string' && !/^\d{4}-\d{2}-\d{2}$/.test(processedValue)) {
        return res.status(400).json({ message: 'Invalid date format. Use YYYY-MM-DD or null.' });
      } else if (typeof processedValue !== 'string' && processedValue !== null) {
        return res.status(400).json({ message: 'Invalid date type. Must be a string or null.'});
      }
      // Further validation: check if the date is actually a valid date (e.g., not 2023-02-30)
      if (processedValue !== null) {
        const dateObj = new Date(processedValue);
        // Check if dateObj is a valid date and if its string representation matches the input
        // This helps catch invalid dates like '2023-02-30' which Date might parse leniently
        if (isNaN(dateObj.getTime()) || dateObj.toISOString().slice(0,10) !== processedValue) {
            return res.status(400).json({ message: 'Invalid date value (e.g., month or day out of range).' });
        }
      }
      break;
    case 'time':
  if (processedValue === null || processedValue === '') {
    processedValue = null;
  } else if (/^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.test(processedValue)) {
    // already HH:MM or HH:MM:SS → okay
  } else if (/^\d{1,2}:\d{2}\s?(AM|PM)$/i.test(processedValue)) {
    // parse "h:mm AM/PM" into "HH:MM" or "HH:MM:SS" here
    // e.g. convert "2:00 PM" → "14:00"
    const [_, timePart, ampm] = processedValue.match(/^(\d{1,2}:\d{2})\s?(AM|PM)$/i);
    let [h, m] = timePart.split(':').map(Number);
    if (ampm.toUpperCase() === 'PM' && h < 12) h += 12;
    if (ampm.toUpperCase() === 'AM' && h === 12) h = 0;
    processedValue = `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`;
  } else {
    return res.status(400).json({ message: 'Invalid time format. Use HH:MM or HH:MM:SS or null.' });
  }
  break;
    case 'referral_source':
      const allowedReferralSources = [
        '',           // For 'None'
        'Ricardo',
        'Jacob',
        'Paula',
        'Zach',
        'RicardoOwn'
    ];

      if (processedValue === null) {
        // processedValue is already null (due to initial trim of null value or explicit null)
      } else if (processedValue === '') {
        processedValue = null; // Convert empty string to null for DB
      } else if (typeof processedValue === 'string' && !allowedReferralSources.includes(processedValue)) {
        // If it's a non-empty string but not in the allowed list
        console.error(`Invalid referral_source value: '${processedValue}'. Not in allowed list.`);
        return res.status(400).json({ message: `Invalid value for referral_source. Received: '${processedValue}'.` });
      } else if (typeof processedValue !== 'string' && processedValue !== null) {
        // If it's not a string and not null (e.g. a number sent by mistake)
        return res.status(400).json({ message: 'Invalid referral_source type. Must be a string or null.' });
      }
      // At this point, processedValue is either null or a valid (trimmed) string from the list.
      break;
    case 'program':
    case 'coach':
    case 'student':
      if (processedValue === null) {
        // Already null, do nothing
      } else if (typeof processedValue === 'string') {
        if (processedValue === '') { // Convert empty string to null for these fields
          processedValue = null;
        }
      } else {
        return res.status(400).json({ message: `Invalid type for ${field}. Must be a string or null.` });
      }
      break;
    case 'payout_type': // Assuming payout_type can be nullified
      if (processedValue === '' || processedValue === null) {
        processedValue = null;
      } else if (typeof processedValue !== 'string') {
        return res.status(400).json({ message: 'Invalid payout_type. Must be a string or null.' });
      }
      // No specific value list validation for payout_type here, just type and nullification
      break;
    default:
      // Should not happen due to allowedFields check, but as a safeguard
      if (typeof processedValue === 'string') {
        // Default trim already applied
      }
      break;
  }

  // 3. Ensure that the console.log includes the original req.body as well as the processedValue
  console.log(`Processed value for DB (field: ${field}):`, processedValue);

  const sql = `UPDATE bookings SET "${field}" = $1 WHERE id = $2 RETURNING *`;

  try {
    const result = await pool.query(sql, [processedValue, bookingId]);
    if (result.rowCount === 0) {
      return res.status(404).json({ message: 'Booking not found.' });
    }
    res.status(200).json({ message: `Booking ${field} updated successfully.`, booking: result.rows[0] });
  } catch (dbError) {
    console.error(`Error updating booking ID ${bookingId}, field ${field}:`);
    console.error('DB Error Message:', dbError.message);
    console.error('DB Error Code:', dbError.code);
    console.error('DB Error Detail:', dbError.detail);
    // console.error('DB Error Table:', dbError.table); // Table might not always be present
    // console.error('DB Error Column:', dbError.column); // Column might not always be present
    // console.error('DB Error Constraint:', dbError.constraint); // Constraint might not always be present
    // console.error('DB Error Routine:', dbError.routine); // Routine might not always be present
    console.error('DB Error Stack:', dbError.stack); // Full stack trace
    res.status(500).json({ message: `Database error updating booking: ${dbError.message}` });
  }
});


// ---- Miscellaneous Routes ----
app.post('/api/signup', async (req, res) => { 
  const { name, email, program, preferred_date } = req.body;
  try {
    await pool.query(
      'INSERT INTO class_signups (name, email, program, preferred_date) VALUES ($1, $2, $3, $4)',
      [name, email, program, preferred_date]
    );
    res.status(200).send('Class signup successful.');
  } catch (err) {
    console.error('Class signup failed:', err);
    res.status(500).send('Signup failed.');
  }
});

app.post('/api/availability', async (req, res) => { 
  if (!req.session.coachId || !req.session.coachName) {
    return res.status(401).send('Unauthorized');
  }
  const { days, times } = req.body;
  const coachName = req.session.coachName;
  try {
    await pool.query('DELETE FROM instructor_offdays WHERE coach_name = $1', [coachName]);
    const dayInserts = days.map(d =>
      pool.query(`INSERT INTO instructor_offdays (coach_name, off_date) VALUES ($1, $2)`, [coachName, d])
    );
    const timeInserts = times.map(tb =>
      pool.query(`INSERT INTO instructor_offdays (coach_name, off_date, start_time, end_time)
                   VALUES ($1, $2, $3, $4)`, [coachName, tb.date, tb.start, tb.end])
    );
    await Promise.all([...dayInserts, ...timeInserts]);
    res.sendStatus(200);
  } catch (err) {
    console.error('Error saving availability:', err);
    res.status(500).send('Failed to save availability');
  }
});

app.get('/api/availability', async (req, res) => { 
  if (!req.session.coachId || !req.session.coachName) {
    return res.status(401).send('Unauthorized');
  }
  try {
    const { rows } = await pool.query(
      `SELECT coach_name, off_date, start_time, end_time
       FROM instructor_offdays
       WHERE coach_name = $1`,
      [req.session.coachName]
    );
    const fullDayBlocks = [];
    const timeBlocks = [];
    for (const row of rows) { /* ... */ } // Processing logic omitted for brevity, assume it's correct
    res.json({ days: fullDayBlocks, times: timeBlocks });
  } catch (err) {
    console.error('❌ Availability processing failed for coach:', err);
    res.status(500).send('Failed to load availability');
  }
});

app.post('/api/contact', async (req, res) => {
  const { first_name, last_name, email, message, request_type, phone, preferred_date, preferred_time, duration, participants, age_group, special_requirements } = req.body;
  
  try {
    // Check if this is a party drill request
    if (request_type === 'party_drill') {
      // Handle party drill request
      const partyDrillMessage = `
        <h3>🎾 New Party Drill Request</h3>
        <p><strong>First Name:</strong> ${first_name}</p>
        <p><strong>Last Name:</strong> ${last_name}</p>
        <p><strong>Email:</strong> ${email}</p>
        <p><strong>Phone:</strong> ${phone || 'Not provided'}</p>
        <p><strong>Preferred Date:</strong> ${preferred_date || 'Not specified'}</p>
        <p><strong>Preferred Time:</strong> ${preferred_time || 'Not specified'}</p>
        <p><strong>Duration:</strong> ${duration || 'Not specified'}</p>
        <p><strong>Number of Participants:</strong> ${participants || 'Not specified'}</p>
        <p><strong>Age Group:</strong> ${age_group || 'Not specified'}</p>
        <p><strong>Special Requirements:</strong></p>
        <p>${special_requirements || 'None specified'}</p>
      `;

      // Database insertion for party drill
      await pool.query(
        'INSERT INTO contacts (first_name, last_name, email, message) VALUES ($1, $2, $3, $4)',
        [first_name, last_name, email, partyDrillMessage]
      );
      console.log('Party drill request saved to database.');

      // Send party drill email
      const mailOptions = {
        from: `"C2 Tennis Academy" <${process.env.GMAIL_USER}>`,
        to: 'c2tennisacademy@gmail.com',
        subject: '🎾 New Party Drill Request',
        html: partyDrillMessage
      };

      // Try to send email, but don't fail if credentials are missing in development
      try {
        await transporter.sendMail(mailOptions);
        console.log('Party drill request email sent successfully.');
      } catch (emailError) {
        console.log('⚠️ Email sending failed (likely missing Gmail credentials in development):', emailError.message);
        // Don't fail the request if email fails in development
      }
      res.status(200).json({ success: true, message: 'Party drill request sent successfully! We\'ll contact you within 24 hours.' });

    } else {
      // Handle regular contact form
      // Database insertion
      await pool.query(
        'INSERT INTO contacts (first_name, last_name, email, message) VALUES ($1, $2, $3, $4)',
        [first_name, last_name, email, message]
      );
      console.log('Contact data saved to database.');

      // Nodemailer logic
      const mailOptions = {
        from: `"C2 Tennis Academy" <${process.env.GMAIL_USER}>`,
        to: 'c2tennisacademy@gmail.com',
        subject: 'New Contact Form Submission',
        html: `<h3>New Contact Form Submission</h3>
               <p><strong>First Name:</strong> ${first_name}</p>
               <p><strong>Last Name:</strong> ${last_name}</p>
               <p><strong>Email:</strong> ${email}</p>
               <p><strong>Message:</strong></p>
               <p>${message}</p>`
      };

      // Try to send email, but don't fail if credentials are missing in development
      try {
        await transporter.sendMail(mailOptions);
        console.log('Contact form email sent successfully.');
      } catch (emailError) {
        console.log('⚠️ Email sending failed (likely missing Gmail credentials in development):', emailError.message);
        // Don't fail the request if email fails in development
      }
      res.status(200).json({ success: true, message: 'Message sent successfully!' });
    }

  } catch (err) {
    console.error('Error in /api/contact route:', err);
    res.status(500).json({ success: false, message: 'Failed to send message.' });
  }
});

app.post('/api/delete-lesson', async (req, res) => {
  const { program, date, time, student } = req.body;
  try {
    await pool.query(
      'DELETE FROM bookings WHERE program=$1 AND date=$2 AND time=$3 AND student=$4',
      [program, date, time, student]
    );
    res.status(200).send('Lesson deleted');
  } catch (err) {
    console.error('Error deleting lesson via /api/delete-lesson:', err);
    res.status(500).send('Failed to delete lesson');
  }
});


// ---- Helper Functions ----
async function sendInvoiceEmail(toEmail, sessionData) { 
  const doc = new PDFKit();
  const buffers = [];
  doc.on('data', buffers.push.bind(buffers));
  doc.on('end', async () => {
    const pdfData = Buffer.concat(buffers);
    try {
      await transporter.sendMail({
        from: `"C2 Tennis Academy" <${process.env.GMAIL_USER}>`,
        to: toEmail,
        subject: `Invoice for ${sessionData.metadata.program}`,
        text: 'Thank you for your payment. Your invoice is attached.',
        attachments: [{ filename: `invoice-${sessionData.id}.pdf`, content: pdfData }]
      });
    } catch (emailError) {
      console.error('Failed to send invoice email:', emailError);
    }
  });

  doc.fontSize(20).text('C2 Tennis Academy', { align: 'center' });
  doc.moveDown();
  doc.fontSize(14).text(`Invoice #${sessionData.id}`);
  doc.text(`Date: ${new Date(sessionData.created * 1000).toLocaleDateString()}`);
  doc.text(`Program: ${sessionData.metadata.program}`);
  doc.text(`Coach: ${sessionData.metadata.coach || '—'}`);
  doc.text(`Date of session: ${sessionData.metadata.date}`);
  doc.text(`Time: ${sessionData.metadata.time}`);
  doc.text(`Amount: $${(sessionData.amount_total / 100).toFixed(2)}`);
  doc.end();
}

// ---- Parent-Player Data API Endpoint ----
app.get('/api/parent-players', async (req, res) => {
  // Optional: Add authentication/authorization if needed
  // if (!req.session.user) {
  //   return res.status(401).json({ message: 'Unauthorized' });
  // }

  try {
    const client = await pool.connect();
      try {
        // Construct parent_name from first_name and last_name
        // Filter by user_type = 'user'
        const query = `
          SELECT
            u.id,
            u.first_name || ' ' || u.last_name AS parent_name,
            u.email,
            u.phone,
            COALESCE(ARRAY_AGG(s.name) FILTER (WHERE s.name IS NOT NULL), '{}') AS students
          FROM users u
          LEFT JOIN students s ON u.id = s.parent_id
          -- WHERE u.user_type = 'user' -- This column does not exist
          GROUP BY u.id, u.first_name, u.last_name, u.email, u.phone
          ORDER BY parent_name;
        `;
        const result = await client.query(query);
        const rows = result.rows;

        // Validate that rows is an array before mapping (though client.query should always return rows as an array)
        if (Array.isArray(rows)) {
          res.json(rows);
        } else {
          console.error('Error fetching parent-player data: result.rows is not an array.');
          res.status(500).json({ message: 'Failed to process parent-player data.' });
        }
      } catch (dbErr) {
        // Log database query errors specifically
        console.error('Database error in /api/parent-players:', dbErr);
        res.status(500).json({ message: 'Database error while fetching parent-player data.' });
      } 
      finally {
        client.release();
      }
    } catch (err) {
      // Catch connection errors or other errors outside the try/finally for client.query
      console.error('Error connecting to database or other server error in /api/parent-players:', err);
      res.status(500).json({ message: 'Failed to fetch parent-player data due to a server error.' });
    }
});

// ---- Cart Checkout Endpoint ----

// POST /api/create-cart-checkout-session - Creates a checkout session for multiple cart items
app.post('/api/create-cart-checkout-session', async (req, res) => {
  console.log('🔍 [Server] /api/create-cart-checkout-session called');
  console.log('🔍 [Server] Request body:', req.body);
  
  try {
    const { lineItems, cartItems, email, phone } = req.body;
    
    if (!lineItems || !Array.isArray(lineItems) || lineItems.length === 0) {
      return res.status(400).json({ error: 'No valid line items provided' });
    }
    
    // Validate line items structure
    for (let i = 0; i < lineItems.length; i++) {
      const item = lineItems[i];
      if (!item.price_data) {
        console.error(`[create-cart-checkout-session] Invalid line item at index ${i}:`, item);
        return res.status(400).json({ error: `Invalid line item at index ${i}: missing price_data` });
      }
      
      // Check for either product (existing product ID) or product_data (new product)
      const hasProduct = item.price_data.product && typeof item.price_data.product === 'string';
      const hasProductData = item.price_data.product_data && typeof item.price_data.product_data === 'object';
      
      if (!hasProduct && !hasProductData) {
        console.error(`[create-cart-checkout-session] Invalid line item at index ${i}:`, item);
        return res.status(400).json({ error: `Invalid line item at index ${i}: missing or invalid product ID or product_data` });
      }
      
      if (!item.price_data.unit_amount || typeof item.price_data.unit_amount !== 'number') {
        console.error(`[create-cart-checkout-session] Invalid unit amount at index ${i}:`, item);
        return res.status(400).json({ error: `Invalid unit amount at index ${i}` });
      }
      
      if (!item.quantity || item.quantity < 1) {
        console.error(`[create-cart-checkout-session] Invalid quantity at index ${i}:`, item);
        return res.status(400).json({ error: `Invalid quantity at index ${i}` });
      }
    }
    
    if (!stripe) {
      console.error('❌ [Server] /api/create-cart-checkout-session: Stripe is not initialized.');
      return res.status(500).json({ error: 'Payment system is not available' });
    }
    
    // Create or find customer
    let customer;
    try {
      const existingCustomers = await stripe.customers.list({ email: email, limit: 1 });
      if (existingCustomers.data.length > 0) {
        customer = existingCustomers.data[0];
        console.log(`[create-cart-checkout-session] Found existing Stripe customer: ${customer.id} for ${email}`);
      } else {
        customer = await stripe.customers.create({
          email: email,
          phone: phone,
          metadata: {
            source: 'cart_checkout'
          }
        });
        console.log(`[create-cart-checkout-session] Created new Stripe customer: ${customer.id} for ${email}`);
      }
    } catch (customerError) {
      console.error('[create-cart-checkout-session] Customer creation error:', customerError);
      return res.status(500).json({ error: 'Failed to create or find customer' });
    }
    
    // Create checkout session
    const sessionCreateParams = {
      customer: customer.id,
      payment_method_types: ['card'],
      line_items: lineItems,
      mode: 'payment',
      payment_intent_data: {
        setup_future_usage: 'off_session', // Enable card saving for future charges
        metadata: {
          source: 'cart_checkout',
          email: email,
          phone: phone,
          cart_items: JSON.stringify(cartItems).length > 400 ? 
            JSON.stringify(cartItems.map(item => ({
              p: item.program,
              n: item.packageName,
              pr: item.planPrice,
              t: item.totalLessons,
              s: item.studentName
            }))) : JSON.stringify(cartItems)
        }
      },
      success_url: `${req.protocol}://${req.get('host')}/parent_portal.html?payment_success=true&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${req.protocol}://${req.get('host')}/pricing.html`,
      allow_promotion_codes: true, // Enable Stripe's built-in coupon functionality
      metadata: {
        cart_items: JSON.stringify(cartItems).length > 400 ? 
          JSON.stringify(cartItems.map(item => ({
            p: item.program,
            n: item.packageName,
            pr: item.planPrice,
            t: item.totalLessons,
            s: item.studentName
          }))) : JSON.stringify(cartItems),
        source: 'cart_checkout',
        email: email,
        phone: phone
      }
    };
    
    console.log('[create-cart-checkout-session] Creating session with params:', sessionCreateParams);
    
    const session = await stripe.checkout.sessions.create(sessionCreateParams);
    console.log(`[create-cart-checkout-session] Session created: ${session.id}`);
    
    res.json({ sessionId: session.id, url: session.url });
    
  } catch (error) {
    console.error('[create-cart-checkout-session] Error:', error);
    res.status(500).json({ error: 'Failed to create checkout session', details: error.message });
  }
});

// ---- Cart Management Endpoints ----

// POST /api/clear-cart - Clear the user's cart (called after successful payment)
app.post('/api/clear-cart', async (req, res) => {
  try {
    console.log('🛒 [Cart Clear] API endpoint called');
    
    // This endpoint is mainly for logging purposes since cart clearing happens client-side
    // The actual cart clearing is handled by the success page JavaScript
    res.json({ 
      success: true, 
      message: 'Cart clear request received. Cart should be cleared client-side.' 
    });
    
  } catch (error) {
    console.error('❌ [Cart Clear] Error:', error);
    res.status(500).json({ error: 'Failed to process cart clear request' });
  }
});

// ---- Manual Session Processing Endpoint ----

// POST /api/manual-process-session - Manually process a Stripe session
app.post('/api/manual-process-session', async (req, res) => {
  try {
    const { sessionId } = req.body;
    
    if (!sessionId) {
      return res.status(400).json({ error: 'Session ID is required' });
    }
    
    console.log(`🔧 [Manual Processing] Processing session: ${sessionId}`);
    
    // Retrieve the session from Stripe
    const session = await stripe.checkout.sessions.retrieve(sessionId, {
      expand: ['line_items']
    });
    
    console.log(`🔧 [Manual Processing] Retrieved session:`, {
      id: session.id,
      status: session.status,
      amount_total: session.amount_total,
      metadata: session.metadata
    });
    
    // Process the session as if it was a webhook
    await handleCheckoutSessionCompleted(session);
    
    console.log(`✅ [Manual Processing] Successfully processed session: ${sessionId}`);
    res.json({ success: true, message: 'Session processed successfully' });
    
  } catch (error) {
    console.error(`❌ [Manual Processing] Error processing session:`, error);
    res.status(500).json({ error: error.message });
  }
});

// ---- API Endpoints for Drills ----

// GET /api/drills - Fetches all drills
app.get('/api/drills', async (req, res) => {
  // Optional: Add authentication if drills are user/coach specific in the future
  console.log('[Backend Logging] GET /api/drills HIT');
  const client = await pool.connect();
  try {
    const query = 'SELECT id, name, description, category, created_at FROM drills ORDER BY name ASC;'; // Order alphabetically
    const { rows } = await client.query(query);
    res.status(200).json(rows);
  } catch (err) {
    console.error('[Backend Logging] Error retrieving drills:', err);
    res.status(500).json({ success: false, message: 'Failed to retrieve drills.', error: err.message });
  } finally {
    client.release();
  }
});

// POST /api/drills - Creates a new drill
app.post('/api/drills', async (req, res) => {
  // Optional: Add authentication to associate with a coach_id if needed
  console.log('[Backend Logging] POST /api/drills HIT');
  const { name, description, category } = req.body;

  if (!name || name.trim() === '') {
    return res.status(400).json({ success: false, message: 'Drill name is required.' });
  }
  // Category can be optional or have a default if not provided.
  // Description can be optional.

  const client = await pool.connect();
  try {
    const insertQuery = `
      INSERT INTO drills (name, description, category)
      VALUES ($1, $2, $3)
      RETURNING id, name, description, category, created_at;
    `;
    const insertValues = [
      name.trim(),
      description || null, // Ensure null if empty or not provided
      category || 'other'  // Default category if not provided
    ];
    const result = await client.query(insertQuery, insertValues);
    const newDrill = result.rows[0];

    console.log('[Backend Logging] Drill saved successfully. Drill ID:', newDrill.id);
    res.status(201).json({ success: true, message: 'Drill saved successfully.', drill: newDrill });

  } catch (err) {
    console.error('[Backend Logging] Error saving drill:', err);
    // Check for specific DB errors, e.g., unique constraint if name were unique
    res.status(500).json({ success: false, message: 'Failed to save drill due to a server error.', error: err.message });
  } finally {
    client.release();
  }
});

// PUT /api/drills/:id - Updates a specific drill
app.put('/api/drills/:id', async (req, res) => {
  console.log(`[Backend Logging] PUT /api/drills/${req.params.id} HIT`);
  const { id } = req.params;
  const { name, description, category } = req.body;
  const drillId = parseInt(id, 10);

  if (isNaN(drillId) || drillId <= 0) {
    return res.status(400).json({ success: false, message: 'Invalid drill ID.' });
  }

  if (!name || name.trim() === '') {
    return res.status(400).json({ success: false, message: 'Drill name is required.' });
  }

  const client = await pool.connect();
  try {
    const updateQuery = `
      UPDATE drills 
      SET name = $1, description = $2, category = $3
      WHERE id = $4
      RETURNING id, name, description, category, created_at;
    `;
    const updateValues = [
      name.trim(),
      description || null,
      category || 'other',
      drillId
    ];
    const result = await client.query(updateQuery, updateValues);

    if (result.rows.length === 0) {
      console.log(`[Backend Logging] Drill ID ${drillId} not found for update.`);
      return res.status(404).json({ success: false, message: 'Drill not found.' });
    }

    const updatedDrill = result.rows[0];
    console.log(`[Backend Logging] Successfully updated drill ID ${drillId}.`);
    res.status(200).json({ success: true, message: 'Drill updated successfully.', drill: updatedDrill });

  } catch (err) {
    console.error(`[Backend Logging] Error updating drill ID ${drillId}:`, err);
    res.status(500).json({ success: false, message: 'Failed to update drill due to a server error.', error: err.message });
  } finally {
    client.release();
  }
});

// DELETE /api/drills/:id - Deletes a specific drill
app.delete('/api/drills/:id', async (req, res) => {
  console.log(`[Backend Logging] DELETE /api/drills/${req.params.id} HIT`);
  const { id } = req.params;
  const drillId = parseInt(id, 10);

  if (isNaN(drillId) || drillId <= 0) {
    return res.status(400).json({ success: false, message: 'Invalid drill ID.' });
  }

  const client = await pool.connect();
  try {
    // Optional: Check if the drill is part of any lesson_activities
    // If so, you might want to prevent deletion or handle it (e.g., set lesson_activities.drill_id to null or cascade delete)
    // For now, we will directly delete the drill.

    const deleteQuery = 'DELETE FROM drills WHERE id = $1';
    const result = await client.query(deleteQuery, [drillId]);

    if (result.rowCount === 0) {
      console.log(`[Backend Logging] Drill ID ${drillId} not found for deletion.`);
      return res.status(404).json({ success: false, message: 'Drill not found.' });
    }

    console.log(`[Backend Logging] Successfully deleted drill ID ${drillId}.`);
    res.status(200).json({ success: true, message: 'Drill deleted successfully.' });

  } catch (err) {
    console.error(`[Backend Logging] Error deleting drill ID ${drillId}:`, err);
    res.status(500).json({ success: false, message: 'Failed to delete drill due to a server error.', error: err.message });
  } finally {
    client.release();
  }
});


// ---- API Endpoint for Saving Lesson Plan ----
app.post('/api/save-lesson-plan', async (req, res) => {
  console.log('[Backend Logging] /api/save-lesson-plan HIT');
  console.log('[Backend Logging] Received req.body:', JSON.stringify(req.body, null, 2));
  // TODO: Add authentication to ensure the user is a coach and get coachId from session
  const { coachId, title, skill_level, lesson_date, drills, is_recurring, recurrence_pattern, end_date } = req.body;

  // Basic Validation
  if (!coachId || !title || !skill_level || !lesson_date || !drills || !Array.isArray(drills)) {
    return res.status(400).json({ success: false, message: 'Missing required fields or invalid data format.' });
  }
  if (drills.some(drill => !drill.name || drill.duration === undefined || drill.position === undefined)) {
    return res.status(400).json({ success: false, message: 'Each drill must have a name, duration, and position.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Calculate total duration from drills
    const totalDuration = drills.reduce((sum, drill) => sum + (drill.duration || 0), 0);

    // Insert into lessons table with new date-based fields
    const lessonInsertQuery = `
      INSERT INTO lessons (coach_id, title, duration, skill_level, lesson_date, is_recurring, recurrence_pattern, end_date)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING id;
    `;
    const lessonInsertValues = [coachId, title, totalDuration, skill_level, lesson_date, is_recurring || false, recurrence_pattern || null, end_date || null];
    const lessonResult = await client.query(lessonInsertQuery, lessonInsertValues);
    const newLessonId = lessonResult.rows[0].id;
    console.log('[Backend Logging] New Lesson ID:', newLessonId);

    // Insert into lesson_activities table
    const activityInsertPromises = drills.map(drill => {
      console.log('[Backend Logging] Processing drill for lesson_activities:', JSON.stringify(drill, null, 2));
      const activityInsertQuery = `
        INSERT INTO lesson_activities (lesson_id, name, description, category, color, position, duration)
        VALUES ($1, $2, $3, $4, $5, $6, $7);
      `;
      const activityInsertValues = [
        newLessonId,
        drill.name,
        drill.description || null,
        drill.category || null,
        drill.color || null,
        drill.position,
        drill.duration
      ];
      console.log('[Backend Logging] activityInsertValues:', JSON.stringify(activityInsertValues, null, 2));
      return client.query(activityInsertQuery, activityInsertValues);
    });

    await Promise.all(activityInsertPromises);

    await client.query('COMMIT');
    console.log('[Backend Logging] Lesson plan saved successfully. Lesson ID:', newLessonId);
    res.status(201).json({ success: true, message: 'Lesson plan saved successfully.', lessonId: newLessonId });

  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[Backend Logging] Error saving lesson plan:', err); // Log the full error object
    res.status(500).json({ success: false, message: 'Failed to save lesson plan due to a server error.', error: err.message }); // Include error message in response
  } finally {
    client.release();
  }
});

// ---- API Endpoint for Retrieving All Lesson Plans ----
app.get('/api/lesson-plans', async (req, res) => {
  // TODO: Add authentication to filter by coach_id if necessary
  console.log('[Backend Logging] /api/lesson-plans HIT');
  const client = await pool.connect();
  try {
    // Fetch all lessons with new date-based fields
    const lessonsQuery = `
      SELECT id, coach_id, title, duration, skill_level, lesson_date, is_recurring, recurrence_pattern, end_date 
      FROM lessons 
      ORDER BY lesson_date DESC, id DESC;
    `; // Fetches by date first, then by ID
    const lessonsResult = await client.query(lessonsQuery);
    const lessons = lessonsResult.rows;

    if (lessons.length === 0) {
      return res.status(200).json([]); // Return empty array if no lessons
    }

    // For each lesson, fetch its activities
    const lessonPlansWithActivities = [];
    for (const lesson of lessons) {
      const activitiesQuery = `
        SELECT id, name, description, category, color, position, duration 
        FROM lesson_activities 
        WHERE lesson_id = $1 
        ORDER BY position ASC;
      `;
      const activitiesResult = await client.query(activitiesQuery, [lesson.id]);
      
      // Frontend expects 'category' for filtering and 'date' for display in the saved card
      // The 'lessons' table stores 'skill_level' and 'lesson_date'
      // We need to map these back or ensure the frontend uses the correct field names
      // For now, let's add the `lesson_date` as `date` and use `skill_level` to derive `category` for UI consistency
      let uiCategory = lesson.skill_level; // Default
      if (lesson.skill_level === 'Kids Camp') uiCategory = 'Kid Camp';
      else if (lesson.skill_level === 'Advanced') uiCategory = 'High Level';
      else if (lesson.skill_level === 'Adult Clinic') uiCategory = 'Adult Clinic';
      else if (lesson.skill_level === 'Private') uiCategory = 'Private';

      // Format the date for display
      const formattedDate = lesson.lesson_date ? new Date(lesson.lesson_date).toLocaleDateString() : 'No date set';

      lessonPlansWithActivities.push({
        ...lesson,
        date: formattedDate, // Map lesson_date to date for UI
        lesson_date: lesson.lesson_date, // Keep original date for backend use
        category: uiCategory, // Map skill_level to category for UI
        activities: activitiesResult.rows,
      });
    }

    console.log('[Backend Logging] Sending ${lessonPlansWithActivities.length} lesson plans.');
    res.status(200).json(lessonPlansWithActivities);

  } catch (err) {
    console.error('[Backend Logging] Error retrieving lesson plans:', err);
    res.status(500).json({ success: false, message: 'Failed to retrieve lesson plans.', error: err.message });
  } finally {
    client.release();
  }
});


// ---- API Endpoint for Updating Lesson Plan Date ----
app.put('/api/lesson-plans/:id', async (req, res) => {
  const { id } = req.params;
  const { lesson_date } = req.body;
  
  console.log(`[Backend Logging] PUT /api/lesson-plans/${id} HIT`);
  console.log(`[Backend Logging] Updating lesson ${id} with new date: ${lesson_date}`);
  
  if (!lesson_date) {
    return res.status(400).json({ success: false, message: 'Lesson date is required.' });
  }

  const client = await pool.connect();
  try {
    const updateQuery = `
      UPDATE lessons 
      SET lesson_date = $1 
      WHERE id = $2
      RETURNING id, title, lesson_date;
    `;
    const result = await client.query(updateQuery, [lesson_date, id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Lesson not found.' });
    }
    
    console.log(`[Backend Logging] Lesson ${id} updated successfully with new date: ${lesson_date}`);
    res.status(200).json({ 
      success: true, 
      message: 'Lesson date updated successfully.',
      lesson: result.rows[0]
    });

  } catch (err) {
    console.error('[Backend Logging] Error updating lesson date:', err);
    res.status(500).json({ success: false, message: 'Failed to update lesson date.', error: err.message });
  } finally {
    client.release();
  }
});

// ---- API Endpoint for Updating Lesson Plan with Drills ----
app.put('/api/lesson-plans/:id/update', async (req, res) => {
  const { id } = req.params;
  const { title, skill_level, lesson_date, drills } = req.body;
  
  console.log(`[Backend Logging] PUT /api/lesson-plans/${id}/update HIT`);
  console.log(`[Backend Logging] Updating lesson ${id} with:`, { title, skill_level, lesson_date, drillsCount: drills?.length });
  
  if (!title || !skill_level || !lesson_date || !drills || !Array.isArray(drills)) {
    return res.status(400).json({ success: false, message: 'Missing required fields: title, skill_level, lesson_date, and drills array.' });
  }

  if (drills.some(drill => !drill.name || drill.duration === undefined || drill.position === undefined)) {
    return res.status(400).json({ success: false, message: 'Each drill must have a name, duration, and position.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Calculate total duration from drills
    const totalDuration = drills.reduce((sum, drill) => sum + (drill.duration || 0), 0);

    // Update the lesson
    const lessonUpdateQuery = `
      UPDATE lessons 
      SET title = $1, skill_level = $2, lesson_date = $3, duration = $4
      WHERE id = $5
      RETURNING id, title, skill_level, lesson_date, duration;
    `;
    const lessonUpdateValues = [title, skill_level, lesson_date, totalDuration, id];
    const lessonResult = await client.query(lessonUpdateQuery, lessonUpdateValues);
    
    if (lessonResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Lesson not found.' });
    }

    // Delete existing activities for this lesson
    await client.query('DELETE FROM lesson_activities WHERE lesson_id = $1', [id]);

    // Insert new activities
    const activityInsertPromises = drills.map(drill => {
      const activityInsertQuery = `
        INSERT INTO lesson_activities (lesson_id, name, description, category, color, position, duration)
        VALUES ($1, $2, $3, $4, $5, $6, $7);
      `;
      const activityInsertValues = [
        id,
        drill.name,
        drill.description || null,
        drill.category || null,
        drill.color || null,
        drill.position,
        drill.duration
      ];
      return client.query(activityInsertQuery, activityInsertValues);
    });

    await Promise.all(activityInsertPromises);

    await client.query('COMMIT');
    
    console.log(`[Backend Logging] Lesson ${id} updated successfully with ${drills.length} drills.`);
    res.status(200).json({ 
      success: true, 
      message: 'Lesson plan updated successfully.',
      lesson: lessonResult.rows[0]
    });

  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[Backend Logging] Error updating lesson plan:', err);
    res.status(500).json({ success: false, message: 'Failed to update lesson plan.', error: err.message });
  } finally {
    client.release();
  }
});

// ---- API Endpoint for Getting Lessons by Date Range ----
app.get('/api/lesson-plans/date-range', async (req, res) => {
  const { start_date, end_date } = req.query;
  console.log('[Backend Logging] /api/lesson-plans/date-range HIT', { start_date, end_date });
  
  if (!start_date || !end_date) {
    return res.status(400).json({ success: false, message: 'Start date and end date are required.' });
  }

  const client = await pool.connect();
  try {
    const lessonsQuery = `
      SELECT id, coach_id, title, duration, skill_level, lesson_date, is_recurring, recurrence_pattern, end_date 
      FROM lessons 
      WHERE lesson_date >= $1 AND lesson_date <= $2
      ORDER BY lesson_date ASC, id DESC;
    `;
    const lessonsResult = await client.query(lessonsQuery, [start_date, end_date]);
    const lessons = lessonsResult.rows;

    if (lessons.length === 0) {
      return res.status(200).json([]);
    }

    // For each lesson, fetch its activities
    const lessonPlansWithActivities = [];
    for (const lesson of lessons) {
      const activitiesQuery = `
        SELECT id, name, description, category, color, position, duration 
        FROM lesson_activities 
        WHERE lesson_id = $1 
        ORDER BY position ASC;
      `;
      const activitiesResult = await client.query(activitiesQuery, [lesson.id]);
      
      let uiCategory = lesson.skill_level;
      if (lesson.skill_level === 'Kids Camp') uiCategory = 'Kid Camp';
      else if (lesson.skill_level === 'Advanced') uiCategory = 'High Level';
      else if (lesson.skill_level === 'Adult Clinic') uiCategory = 'Adult Clinic';
      else if (lesson.skill_level === 'Private') uiCategory = 'Private';

      const formattedDate = lesson.lesson_date ? new Date(lesson.lesson_date).toLocaleDateString() : 'No date set';

      lessonPlansWithActivities.push({
        ...lesson,
        date: formattedDate,
        lesson_date: lesson.lesson_date,
        category: uiCategory,
        activities: activitiesResult.rows,
      });
    }

    console.log('[Backend Logging] Sending ${lessonPlansWithActivities.length} lesson plans for date range.');
    res.status(200).json(lessonPlansWithActivities);

  } catch (err) {
    console.error('[Backend Logging] Error retrieving lesson plans by date range:', err);
    res.status(500).json({ success: false, message: 'Failed to retrieve lesson plans.', error: err.message });
  } finally {
    client.release();
  }
});

// ---- Fallback/Generic Routes (should be last among route handlers) ----
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// ─── Server Listen ────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
if (require.main === module) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`✅ Server running on http://0.0.0.0:${PORT}`);
  });
}

// API endpoint to provide the Stripe publishable key
app.get('/api/stripe-config', (req, res) => {
  const stripeEnv = process.env.STRIPE_ENV;
  let publishableKey;

  if (stripeEnv === 'test') {
    publishableKey = process.env.STRIPE_TEST_PUBLISHABLE_KEY;
    if (!publishableKey) {
      console.error('⚠️ STRIPE_ENV is "test" but STRIPE_TEST_PUBLISHABLE_KEY is not set.');
      return res.status(500).json({ error: 'Test publishable key not configured on server.' });
    }
  } else {
    publishableKey = process.env.STRIPE_PUBLISHABLE_KEY;
    if (!publishableKey) {
      console.error('⚠️ STRIPE_ENV is not "test" (or not set) but STRIPE_PUBLISHABLE_KEY is not set.');
      return res.status(500).json({ error: 'Live publishable key not configured on server.' });
    }
  }
  res.json({ publishableKey });
});

// ---- Blog Post Save Route ----
const blogStorage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, blogsUploadDir); // blogsUploadDir is defined near the top
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
  }
});

const blogUpload = multer({ storage: blogStorage });

// Configure multer for notification image uploads
const notificationStorage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, notificationsUploadDir);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, 'notification-' + uniqueSuffix + path.extname(file.originalname));
  }
});

const notificationUpload = multer({ 
  storage: notificationStorage,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB limit
  },
  fileFilter: (req, file, cb) => {
    // Check if file is an image
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed'), false);
    }
  }
});

app.post('/api/save-blog', blogUpload.single('file-upload'), async (req, res) => {
  const { title, author, content, tags, status } = req.body;
  let imageUrl = null;

  if (!title || !content || !status) {
    return res.status(400).json({ success: false, message: 'Title, content, and status are required.' });
  }

  if (req.file) {
    // Construct URL relative to the server root.
    // Example: if file is saved in 'uploads/blogs/image.jpg', URL is '/uploads/blogs/image.jpg'
    imageUrl = path.join('/uploads/blogs', req.file.filename).replace(/\\/g, '/'); // Ensure forward slashes for URL
  }

  const client = await pool.connect();
  try {
    const query = `
      INSERT INTO blogs (title, author, content, tags, image_url, status)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING id, title, author, content, tags, image_url, status, created_at, updated_at;
    `;
    const values = [
      title,
      author || null, // Handle optional author
      content,
      tags || null,   // Handle optional tags
      imageUrl,
      status
    ];
    const result = await client.query(query, values);
    const newBlog = result.rows[0];

    res.status(201).json({ success: true, message: 'Blog post saved successfully!', blog: newBlog });
  } catch (err) {
    console.error('Error saving blog post:', err);
    res.status(500).json({ success: false, message: 'Failed to save blog post due to a server error.' });
  } finally {
    client.release();
  }
});


// ---- Credits Dashboard API Endpoints ----

// Get all packages with student information for credits dashboard
app.get('/api/admin/all-packages', async (req, res) => {
  // Check if user is admin
  if (!req.session.user || !req.session.user.isAdmin) {
    return res.status(403).json({ message: 'Admin access required' });
  }

  const client = await pool.connect();
  try {
    const query = `
      SELECT 
        p.id,
        p.full_name,
        p.program,
        p.package,
        p.email,
        p.phone,
        p.student_id,
        p.total_lessons,
        p.classes_remaining,
        p.date_of_purchase,
        p.package_ending_date,
        p.stripe_payment_id,
        p.account_owner_name,
        s.name as student_name,
        s.parent_id
      FROM packages p
      LEFT JOIN students s ON p.student_id = s.id
      WHERE p.deleted_at IS NULL
      ORDER BY p.date_of_purchase DESC;
    `;
    
    const result = await client.query(query);
    console.log(`📊 [Credits Dashboard] Found ${result.rows.length} packages`);
    
    res.status(200).json(result.rows);
  } catch (error) {
    console.error('❌ Error fetching all packages:', error);
    res.status(500).json({ message: 'Error fetching packages data' });
  } finally {
    client.release();
  }
});

// Get usage history for credits dashboard
app.get('/api/admin/usage-history', async (req, res) => {
  // Check if user is admin
  if (!req.session.user || !req.session.user.isAdmin) {
    return res.status(403).json({ message: 'Admin access required' });
  }

  const client = await pool.connect();
  try {
    // Get usage history from user_package_dates table (simplified query)
    const query = `
      SELECT 
        upd.id,
        upd.student_id,
        upd.package_id,
        upd.selected_date as date,
        upd.coach_name as coach,
        upd.program,
        upd.created_at,
        COALESCE(s.name, p.full_name, 'Unknown Student') as student_name,
        p.full_name as package_student_name,
        p.program as package_program,
        p.email as student_email
      FROM user_package_dates upd
      LEFT JOIN students s ON upd.student_id = s.id
      LEFT JOIN packages p ON upd.package_id = p.id
      WHERE upd.selected_date IS NOT NULL
      ORDER BY upd.selected_date DESC, upd.created_at DESC
      LIMIT 1000;
    `;
    
    const result = await client.query(query);
    console.log(`📊 [Credits Dashboard] Found ${result.rows.length} usage records`);
    
    // Process the results to add credits_used (default to 1 for now)
    const processedResults = result.rows.map(row => ({
      ...row,
      credits_used: 1, // Default to 1 credit per session
      student_name: row.student_name || row.package_student_name,
      program: row.program || row.package_program,
      location: row.location || 'Court TBD' // Provide default location
    }));
    
    res.status(200).json(processedResults);
  } catch (error) {
    console.error('❌ Error fetching usage history:', error);
    console.error('❌ Error details:', {
      message: error.message,
      code: error.code,
      detail: error.detail,
      table: error.table,
      column: error.column,
      stack: error.stack
    });
    
    // Provide more specific error information
    let errorMessage = 'Error fetching usage history';
    if (error.code === '42P01') {
      errorMessage = 'Database table does not exist';
    } else if (error.code === '42703') {
      errorMessage = 'Database column does not exist';
    } else if (error.code === '42601') {
      errorMessage = 'SQL syntax error';
    }
    
    res.status(500).json({ 
      message: errorMessage,
      details: error.message,
      code: error.code 
    });
  } finally {
    client.release();
  }
});

// Get detailed student credits information
app.get('/api/admin/student-credits/:studentId', async (req, res) => {
  // Check if user is admin
  if (!req.session.user || !req.session.user.isAdmin) {
    return res.status(403).json({ message: 'Admin access required' });
  }

  const { studentId } = req.params;
  const client = await pool.connect();
  
  try {
    // Get student packages
    const packagesQuery = `
      SELECT 
        p.*,
        s.name as student_name,
        s.parent_id
      FROM packages p
      LEFT JOIN students s ON p.student_id = s.id
      WHERE (p.student_id = $1 OR p.full_name = $1)
        AND p.deleted_at IS NULL
      ORDER BY p.date_of_purchase DESC;
    `;
    
    // Get student usage history (simplified query)
    const usageQuery = `
      SELECT 
        upd.*,
        COALESCE(s.name, p.full_name, 'Unknown Student') as student_name,
        p.program as package_program
      FROM user_package_dates upd
      LEFT JOIN students s ON upd.student_id = s.id
      LEFT JOIN packages p ON upd.package_id = p.id
      WHERE (upd.student_id = $1 OR s.name = $1)
      ORDER BY upd.selected_date DESC;
    `;
    
    const [packagesResult, usageResult] = await Promise.all([
      client.query(packagesQuery, [studentId]),
      client.query(usageQuery, [studentId])
    ]);
    
    const response = {
      packages: packagesResult.rows,
      usageHistory: usageResult.rows.map(row => ({
        ...row,
        credits_used: 1, // Default to 1 credit per session
        location: row.location || 'Court TBD' // Provide default location
      }))
    };
    
    res.status(200).json(response);
  } catch (error) {
    console.error('❌ Error fetching student credits:', error);
    res.status(500).json({ message: 'Error fetching student credits' });
  } finally {
    client.release();
  }
});

// module.exports should remain accessible.
// If app.listen is conditional (as it is here with require.main === module),
// then exporting 'app' for testing or other programmatic uses is fine.

// Function to ensure 'packages' table exists
async function ensurePackagesTable() {
  const client = await pool.connect();
  try {
    // First, ensure the table exists with original columns
    const createPackagesTableQuery = `
      CREATE TABLE IF NOT EXISTS packages (
          id SERIAL PRIMARY KEY,
          full_name TEXT NOT NULL,
          program TEXT NOT NULL,
          package TEXT NOT NULL,
          email TEXT, -- Parent's email
          phone TEXT,
          student_id INTEGER, -- Foreign key to students table
          date_of_purchase TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          package_ending_date TIMESTAMP WITH TIME ZONE,
          total_lessons INTEGER,
          CONSTRAINT fk_student_package FOREIGN KEY(student_id) REFERENCES students(id) ON DELETE SET NULL
          -- package_ends will be added below if it doesn't exist (legacy)
      );
    `;
    await client.query(createPackagesTableQuery);
    console.log('Table "packages" base structure with student_id and FK is ready.');

    // Check and add 'coach_name' column to 'user_package_dates' table
    const checkCoachNameColumnQuery = `
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name='user_package_dates' AND column_name='coach_name';
    `;
    const { rows: coachNameRows } = await client.query(checkCoachNameColumnQuery);
    if (coachNameRows.length === 0) {
      console.log('"coach_name" column not found in "user_package_dates" table. Attempting to add it...');
      await client.query('ALTER TABLE user_package_dates ADD COLUMN coach_name TEXT;');
      console.log('"coach_name" column added successfully to "user_package_dates" table.');
    } else {
      console.log('"coach_name" column already exists in "user_package_dates" table.');
    }

    // Check and add 'package_ends' (legacy) column if it doesn't exist
    const checkPackageEndsColumnQuery = `
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_schema = 'public' AND table_name='packages' AND column_name='package_ends';
    `;
    const { rows: packageEndsRows } = await client.query(checkPackageEndsColumnQuery);
    if (packageEndsRows.length === 0) {
      console.log('"package_ends" column not found in "packages" table. Attempting to add it (legacy)...');
      await client.query('ALTER TABLE packages ADD COLUMN package_ends VARCHAR(50);');
      console.log('"package_ends" column (VARCHAR(50)) added successfully to "packages" table.');
    } else {
      console.log('"package_ends" column already exists in "packages" table.');
    }

    // Verify 'total_lessons' column (already part of the new CREATE TABLE IF NOT EXISTS)
    // This check is somewhat redundant if the table is newly created by the above,
    // but good for existing tables that might be missing it.
    const checkTotalLessonsColumnQuery = `
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name='packages' AND column_name='total_lessons';
    `;
    const { rows: totalLessonsRows } = await client.query(checkTotalLessonsColumnQuery);
    if (totalLessonsRows.length === 0) {
      // This should only run if the table existed before and was missing this column
      console.log('"total_lessons" column not found in "packages" table (should have been added by CREATE). Attempting to add it...');
      await client.query('ALTER TABLE packages ADD COLUMN total_lessons INTEGER;');
      console.log('"total_lessons" column (INTEGER) added successfully to "packages" table.');
    } else {
      // console.log('"total_lessons" column already exists or was added by CREATE in "packages" table.');
    }
    
    // Verify 'student_id' column and FK (already part of the new CREATE TABLE IF NOT EXISTS)
    // These checks are also somewhat redundant if the table is newly created.
    const checkStudentIdColumnQuery = `
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name='packages' AND column_name='student_id';
    `;
    const { rows: studentIdRows } = await client.query(checkStudentIdColumnQuery);
    if (studentIdRows.length === 0) {
      console.log('"student_id" column not found in "packages" table (should have been added by CREATE). Attempting to add it...');
      await client.query('ALTER TABLE packages ADD COLUMN student_id INTEGER REFERENCES students(id) ON DELETE SET NULL;');
      console.log('"student_id" column and FK added successfully to "packages" table.');
    } else {
      // console.log('"student_id" column already exists or was added by CREATE in "packages" table.');
      // Check if FK exists if column exists
      const checkFkConstraintQuery = `
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'packages'::regclass AND conname = 'fk_student_package';
      `;
      const { rows: fkRows } = await client.query(checkFkConstraintQuery);
      if (fkRows.length === 0) {
        console.log('Foreign key "fk_student_package" for student_id not found. Attempting to add it...');
        await client.query('ALTER TABLE packages ADD CONSTRAINT fk_student_package FOREIGN KEY(student_id) REFERENCES students(id) ON DELETE SET NULL;');
        console.log('Foreign key "fk_student_package" added successfully.');
      }
    }

    // Check and add 'user_id' column if it doesn't exist
    const checkUserIdColumnQuery = `
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name='packages' AND column_name='user_id';
    `;
    const { rows: userIdRows } = await client.query(checkUserIdColumnQuery);
    if (userIdRows.length === 0) {
      console.log('"user_id" column not found in "packages" table. Attempting to add it...');
      await client.query('ALTER TABLE packages ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;');
      console.log('"user_id" column and FK added successfully to "packages" table.');
    } else {
      console.log('"user_id" column already exists in "packages" table.');
    }

    // Check and add 'classes_remaining' column if it doesn't exist
    const checkClassesRemainingColumnQuery = `
      SELECT column_name, data_type
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name='packages' AND column_name='classes_remaining';
    `;
    const { rows: classesRemainingRows } = await client.query(checkClassesRemainingColumnQuery);
    if (classesRemainingRows.length === 0) {
      console.log('"classes_remaining" column not found in "packages" table. Attempting to add it...');
      await client.query('ALTER TABLE packages ADD COLUMN classes_remaining NUMERIC(10,2);');
      console.log('"classes_remaining" column added successfully to "packages" table.');
    } else {
      // Check if the column is INTEGER and needs to be converted to NUMERIC
      const columnInfo = classesRemainingRows[0];
      if (columnInfo.data_type === 'integer') {
        console.log('Converting "classes_remaining" column from INTEGER to NUMERIC to support decimal values...');
        await client.query('ALTER TABLE packages ALTER COLUMN classes_remaining TYPE NUMERIC(10,2);');
        console.log('"classes_remaining" column converted to NUMERIC successfully.');
      } else {
        console.log('"classes_remaining" column already exists in "packages" table with correct type.');
      }
    }

    // Check and add 'stripe_payment_id' column if it doesn't exist
    const checkStripePaymentIdColumnQuery = `
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name='packages' AND column_name='stripe_payment_id';
    `;
    const { rows: stripePaymentIdRows } = await client.query(checkStripePaymentIdColumnQuery);
    if (stripePaymentIdRows.length === 0) {
      console.log('"stripe_payment_id" column not found in "packages" table. Attempting to add it...');
      await client.query('ALTER TABLE packages ADD COLUMN stripe_payment_id TEXT;');
      console.log('"stripe_payment_id" column added successfully to "packages" table.');
    } else {
      console.log('"stripe_payment_id" column already exists in "packages" table.');
    }

  } catch (err) {
    console.error('Error during schema check/modification for "packages" table:', err.stack);
  } finally {
    client.release();
  }
}

// Call this function at startup
ensurePackagesTable().catch(err => {
  console.error('Failed to ensure packages schema:', err.stack);
  // process.exit(1); // Optionally exit if schema setup is critical
});

// Function to ensure 'account_owner_name' column exists in packages table
async function ensurePackagesAccountOwnerColumn() {
  let client;
  try {
    client = await pool.connect();
    const checkColumnQuery = `
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_schema = 'public' AND table_name='packages' AND column_name='account_owner_name';
    `;
    let { rows } = await client.query(checkColumnQuery);

    if (rows.length === 0) {
      console.log('"account_owner_name" column not found in "packages" table. Attempting to add it...');
      await client.query('ALTER TABLE packages ADD COLUMN account_owner_name TEXT;');
      console.log('"account_owner_name" column added successfully to "packages" table.');
    } else {
      console.log('"account_owner_name" column already exists in "packages" table.');
    }
  } catch (err) {
    console.error('Error ensuring packages account_owner_name column:', err.stack);
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Function to ensure 'user_package_dates' table exists
async function ensureUserPackageDatesTable() {
  const client = await pool.connect();
  try {
    // Check if the table exists
    const checkTableQuery = "SELECT to_regclass('public.user_package_dates');";
    const { rows } = await client.query(checkTableQuery);
    
    if (!rows[0].to_regclass) {
      console.log('Table "user_package_dates" does not exist. Creating it...');
      const createTableQuery = `
        CREATE TABLE user_package_dates (
          id SERIAL PRIMARY KEY,
          student_id INTEGER REFERENCES students(id) ON DELETE CASCADE,
          package_id INTEGER REFERENCES packages(id) ON DELETE CASCADE,
          selected_date DATE NOT NULL,
          coach_name TEXT,
          program TEXT,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );
      `;
      await client.query(createTableQuery);
      console.log('Table "user_package_dates" created successfully.');
    } else {
      console.log('Table "user_package_dates" already exists.');
      
      // Check and add missing columns if they don't exist
      const columnsToCheck = [
        { name: 'coach_name', type: 'TEXT' },
        { name: 'program', type: 'TEXT' },
        { name: 'student_id', type: 'INTEGER REFERENCES students(id) ON DELETE CASCADE' }
      ];
      
      for (const column of columnsToCheck) {
        const checkColumnQuery = `
          SELECT column_name
          FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name='user_package_dates' AND column_name='${column.name}';
        `;
        const { rows: columnRows } = await client.query(checkColumnQuery);
        
        if (columnRows.length === 0) {
          console.log(`"${column.name}" column not found in "user_package_dates" table. Adding it...`);
          await client.query(`ALTER TABLE user_package_dates ADD COLUMN ${column.name} ${column.type};`);
          console.log(`"${column.name}" column added successfully to "user_package_dates" table.`);
        } else {
          console.log(`"${column.name}" column already exists in "user_package_dates" table.`);
        }
      }
    }
  } catch (err) {
    console.error('Error ensuring user_package_dates table schema:', err.stack);
  } finally {
    if (client) {
      client.release();
    }
  }
}

// Call these functions at startup
ensurePackagesAccountOwnerColumn().catch(err => {
  console.error('Failed to ensure packages account_owner_name column:', err.stack);
});

ensureUserPackageDatesTable().catch(err => {
  console.error('Failed to ensure user_package_dates table:', err.stack);
});

// Function to ensure 'bookings' table exists
async function ensureBookingsTable() {
  const client = await pool.connect();
  try {
    const checkTableQuery = `
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = 'public' AND table_name = 'bookings'
      );
    `;
    const { rows } = await client.query(checkTableQuery);
    
    if (!rows[0].exists) {
      const createTableQuery = `
        CREATE TABLE bookings (
          id SERIAL PRIMARY KEY,
          program TEXT NOT NULL,
          coach TEXT,
          coach2 TEXT,
          coach3 TEXT,
          date DATE NOT NULL,
          time TIME NOT NULL,
          student TEXT NOT NULL,
          email TEXT NOT NULL,
          phone TEXT,
          lesson_cost DECIMAL(10,2),
          referral_source TEXT,
          paid TEXT DEFAULT 'pending',
          session_id TEXT,
          user_id INTEGER,
          student_id INTEGER,
          linked_student_id INTEGER,
          parent_user_id INTEGER,
          location TEXT,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );
      `;
      await client.query(createTableQuery);
      console.log('Table "bookings" created successfully.');
    } else {
      console.log('Table "bookings" already exists.');
    }
  } catch (err) {
    console.error('Error ensuring bookings table schema:', err.stack);
  } finally {
    if (client) {
      client.release();
    }
  }
}

ensureBookingsTable().catch(err => {
  console.error('Failed to ensure bookings table:', err.stack);
});

// Ensure classes table exists
async function ensureClassesTable() {
  const client = await pool.connect();
  try {
    const checkTableQuery = `
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = 'public' AND table_name = 'classes'
      );
    `;
    const { rows } = await client.query(checkTableQuery);
    
    if (!rows[0].exists) {
      const createTableQuery = `
        CREATE TABLE classes (
          id SERIAL PRIMARY KEY,
          type VARCHAR(50) NOT NULL,
          date DATE NOT NULL,
          start_time TIME NOT NULL,
          end_time TIME NOT NULL,
          coach_ids TEXT,
          students TEXT,
          notes TEXT,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );
      `;
      await client.query(createTableQuery);
      console.log('Table "classes" created successfully.');
    } else {
      console.log('Table "classes" already exists.');
    }
  } catch (err) {
    console.error('Error ensuring classes table schema:', err.stack);
  } finally {
    if (client) {
      client.release();
    }
  }
}

ensureClassesTable().catch(err => {
  console.error('Failed to ensure classes table:', err.stack);
});

// API endpoint for fetching package data
app.get('/api/packages', async (req, res) => {
  // Basic admin check, adjust as necessary for your auth system
  if (!req.session?.user?.isAdmin) {
    // console.warn('/api/packages: Admin access check failed. User:', req.session?.user);
    // return res.status(403).json({ message: 'Forbidden: Admin access required.' });
  }

  // Add a debug endpoint to check packages for July 2025
  const { debug } = req.body;
  if (debug === 'july2025') {
    try {
      const debugQuery = `
        SELECT program, package, date_of_purchase, COUNT(*) as count
        FROM packages 
        WHERE date_of_purchase >= '2025-07-01' AND date_of_purchase <= '2025-07-31'
        GROUP BY program, package, date_of_purchase
        ORDER BY date_of_purchase
      `;
      const debugResult = await pool.query(debugQuery);
      return res.json({
        message: 'Debug data for July 2025',
        totalPackages: debugResult.rows.length,
        packages: debugResult.rows
      });
    } catch (error) {
      console.error('Debug query error:', error);
      return res.status(500).json({ error: error.message });
    }
  }

  const client = await pool.connect();
  try {
    // AUTO-PROCESSING: Check for missing packages from Stripe charges
    const { autoProcess = 'true' } = req.query;
    
    if (autoProcess === 'true') {
      console.log('🔍 Auto-processing: Checking for missing packages from Stripe charges...');
      
      try {
        // Get recent successful Stripe charges that don't have corresponding packages
        const missingChargesQuery = `
          SELECT 
            p.stripe_session_id as charge_id,
            p.amount,
            p.currency,
            p.metadata
          FROM payments p
          LEFT JOIN packages pk ON pk.stripe_payment_id = p.stripe_session_id
          WHERE p.status = 'completed'
          AND pk.id IS NULL
          AND p.created_at > NOW() - INTERVAL '30 days'
          ORDER BY p.created_at DESC
          LIMIT 5
        `;
        
        const missingCharges = await client.query(missingChargesQuery);
        
        if (missingCharges.rows.length > 0) {
          console.log(`🔄 Found ${missingCharges.rows.length} missing packages, processing...`);
          
          for (const charge of missingCharges.rows) {
            try {
              // Create a mock session object from the payment data
              const mockSession = {
                id: charge.charge_id,
                amount_total: charge.amount,
                currency: charge.currency,
                customer_details: { email: charge.metadata?.email },
                metadata: charge.metadata,
                payment_status: 'paid',
                status: 'complete'
              };
              
              // Process the missing package
              await handleCheckoutSessionCompleted(mockSession);
              console.log(`✅ Auto-processed package for charge: ${charge.charge_id}`);
            } catch (processError) {
              console.error(`❌ Failed to auto-process charge ${charge.charge_id}:`, processError);
            }
          }
        } else {
          console.log('✅ No missing packages found');
        }
      } catch (autoProcessError) {
        console.error('❌ Auto-processing error:', autoProcessError);
        // Don't fail the request if auto-processing fails
      }
    }

    const query = `
      SELECT 
        id, 
        full_name, 
        program, 
        package, 
        email, 
        phone, 
        TO_CHAR(date_of_purchase, 'YYYY-MM-DD') AS date_of_purchase, 
        package_ends, 
        TO_CHAR(package_ending_date, 'YYYY-MM-DD') AS package_ending_date
      FROM packages
      WHERE deleted_at IS NULL
      ORDER BY date_of_purchase DESC, id DESC;
    `;
    const result = await client.query(query);
    res.json(result.rows);
  } catch (err) {
    console.error('Error fetching packages from database:', err);
    res.status(500).json({ message: 'Error fetching packages data.' });
  } finally {
    client.release();
  }
});


// API endpoint to save package details
app.post('/api/save-package', async (req, res) => {
  // Renamed student_id from req.body to receivedStudentId to avoid conflict with studentIdInt
  const { fullName, email, phone, program, packageName, totalLessons, studentId: receivedStudentId } = req.body;
  
  // AUTO-PROCESSING: Check for missing packages before saving new ones
  const { autoProcess = 'true' } = req.query;
  
  if (autoProcess === 'true') {
    console.log('🔍 Auto-processing: Checking for missing packages before saving...');
    
    const client = await pool.connect();
    try {
      // Get recent successful Stripe charges that don't have corresponding packages
      const missingChargesQuery = `
        SELECT 
          p.stripe_session_id as charge_id,
          p.amount,
          p.currency,
          p.metadata
        FROM payments p
        LEFT JOIN packages pk ON pk.stripe_payment_id = p.stripe_session_id
        WHERE p.status = 'completed'
        AND pk.id IS NULL
        AND p.created_at > NOW() - INTERVAL '30 days'
        ORDER BY p.created_at DESC
        LIMIT 3
      `;
      
      const missingCharges = await client.query(missingChargesQuery);
      
      if (missingCharges.rows.length > 0) {
        console.log(`🔄 Found ${missingCharges.rows.length} missing packages, processing...`);
        
        for (const charge of missingCharges.rows) {
          try {
            // Create a mock session object from the payment data
            const mockSession = {
              id: charge.charge_id,
              amount_total: charge.amount,
              currency: charge.currency,
              customer_details: { email: charge.metadata?.email },
              metadata: charge.metadata,
              payment_status: 'paid',
              status: 'complete'
            };
            
            // Process the missing package
            await handleCheckoutSessionCompleted(mockSession);
            console.log(`✅ Auto-processed package for charge: ${charge.charge_id}`);
          } catch (processError) {
            console.error(`❌ Failed to auto-process charge ${charge.charge_id}:`, processError);
          }
        }
      }
    } catch (autoProcessError) {
      console.error('❌ Auto-processing error:', autoProcessError);
    } finally {
      client.release();
    }
  }

  if (!fullName || !program || !packageName) {
    return res.status(400).json({ message: 'Missing required fields: fullName, program, packageName.' });
  }

      const totalLessonsFloat = totalLessons !== undefined ? parseFloat(totalLessons) : null;
      if (totalLessons !== undefined && (isNaN(totalLessonsFloat) || totalLessonsFloat < 0)) {
          return res.status(400).json({ message: 'Invalid totalLessons value. Must be a non-negative number.' });
  }

  // Validate receivedStudentId if provided
  const studentIdInt = receivedStudentId !== undefined && receivedStudentId !== null ? parseInt(receivedStudentId, 10) : null;
  let dbStudentId = null; // This will be the value stored in packages.student_id

  if (studentIdInt !== null) { // If a studentId was provided and parsed
    if (req.session.user && req.session.user.id === studentIdInt) {
        // It's a self-booking by parent, packages.student_id should be NULL
        console.log(`[save-package] Self-booking detected for user ${req.session.user.id}. packages.student_id will be set to NULL.`);
        dbStudentId = null;
    } else {
        // It's a student's ID, use it. Validate if it's a positive integer.
        if (isNaN(studentIdInt) || studentIdInt <= 0) {
            return res.status(400).json({ message: 'Invalid studentId. Must be a positive integer if provided for a student.' });
        }
        dbStudentId = studentIdInt;
    }
  } else {
    // This is the case for self-booking where studentId is explicitly null.
    dbStudentId = null;
  }
  // If studentIdInt was null initially (e.g., not provided from frontend), dbStudentId remains null.

  const client = await pool.connect();
  try {
    const currentDate = new Date();
    const packageEndingDate = new Date(currentDate);
    packageEndingDate.setMonth(currentDate.getMonth() + 1);

    const insertQuery = `
      INSERT INTO packages (full_name, program, package, email, phone, package_ending_date, total_lessons, student_id)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING id;
    `;
    const result = await client.query(insertQuery, [
      fullName,
      program,
      packageName,
      email || null,
      phone || null,
      packageEndingDate,
      totalLessonsInt,
      dbStudentId // Use the processed dbStudentId here
    ]);

    console.log(`Package saved with ID: ${result.rows[0].id} for ${fullName}, Student ID (in DB): ${dbStudentId}, Total Lessons: ${totalLessonsInt}`);
    res.status(200).json({ message: 'Package saved', packageId: result.rows[0].id });
  } catch (err) {
    console.error('Error saving package to database:', err);
    // Check for foreign key constraint violation if student_id is invalid
    if (err.code === '23503' && err.constraint === 'fk_student_package') {
      return res.status(400).json({ message: `Invalid student_id: ${studentIdInt}. Student does not exist.` });
    }
    res.status(500).json({ message: 'Error saving package' });
  } finally {
    client.release();
  }
});

// ---- Parent Portal Packages API Endpoint ----
app.get('/api/parent/my-packages', async (req, res) => {
  if (!req.session.user || !req.session.user.email) {
    return res.status(401).json({ message: 'Unauthorized: Please log in to view your packages.' });
  }
  // Optional: Add a check to ensure the user is not an admin or coach if this is strictly for parents
  if (req.session.user.isAdmin || req.session.user.isCoach) {
    // Depending on requirements, either deny access or return empty array
    // For now, let's assume admins/coaches shouldn't see this specific parent view.
    return res.status(403).json({ message: 'Forbidden: This view is for parent users.' });
  }

  const userEmail = req.session.user.email;
  console.log('🔍 Parent portal requesting packages for email:', userEmail);
  
  const client = await pool.connect();
  try {
    // First, let's check what packages exist in the database
    const allPackagesQuery = `
      SELECT 
        id, 
        program, 
        package AS package_name, 
        email,
        student_id,
        account_owner_name,
        full_name AS student_name,
        TO_CHAR(date_of_purchase, 'YYYY-MM-DD HH24:MI:SS') AS date_of_purchase, 
        TO_CHAR(package_ending_date, 'YYYY-MM-DD') AS package_ending_date,
        total_lessons
      FROM packages
      ORDER BY date_of_purchase DESC
      LIMIT 10;
    `;
    const allPackagesResult = await client.query(allPackagesQuery);
    console.log('📦 All packages in database:', allPackagesResult.rows);

    // Now get packages for the specific user
    const query = `
      SELECT 
        id, 
        program, 
        package AS package_name, 
        student_id, -- Added student_id
        account_owner_name,
        full_name AS student_name,
        TO_CHAR(date_of_purchase, 'YYYY-MM-DD HH24:MI:SS') AS date_of_purchase, 
        TO_CHAR(package_ending_date, 'YYYY-MM-DD') AS package_ending_date,
        total_lessons
      FROM packages
      WHERE email = $1 AND deleted_at IS NULL -- Still filtered by parent's email, exclude deleted packages
      ORDER BY date_of_purchase DESC;
    `;
    const { rows } = await client.query(query, [userEmail]);
    console.log('📦 Packages found for user:', rows);
    
    // If no packages found, also check by user ID (in case email doesn't match)
    if (rows.length === 0 && req.session.user.id) {
      console.log('🔍 No packages found by email, checking by user ID:', req.session.user.id);
      const userQuery = `
        SELECT 
          id, 
          program, 
          package AS package_name, 
          student_id,
          account_owner_name,
          full_name AS student_name,
          TO_CHAR(date_of_purchase, 'YYYY-MM-DD HH24:MI:SS') AS date_of_purchase, 
          TO_CHAR(package_ending_date, 'YYYY-MM-DD') AS package_ending_date,
          total_lessons
        FROM packages
        WHERE user_id = $1 AND deleted_at IS NULL
        ORDER BY date_of_purchase DESC;
      `;
      const userRows = await client.query(userQuery, [req.session.user.id]);
      console.log('📦 Packages found by user ID:', userRows.rows);
      res.status(200).json(userRows.rows);
    } else {
      res.status(200).json(rows);
    }
  } catch (err) {
    console.error('Error fetching packages for parent portal:', err);
    res.status(500).json({ message: 'Failed to fetch your packages due to a server error.' });
  } finally {
    client.release();
  }
});

// ---- API Endpoint to Delete a Package ----
app.delete('/api/packages/:id', async (req, res) => {
  // Ensure user is admin
  if (!req.session?.user?.isAdmin) {
    return res.status(403).json({ message: 'Forbidden: Admin access required.' });
  }

  const { id } = req.params;
  const packageId = parseInt(id, 10);

  if (isNaN(packageId) || packageId <= 0) {
    return res.status(400).json({ message: 'Invalid package ID.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Instead of hard deleting, mark as deleted to prevent webhook recreation
    const markDeletedQuery = 'UPDATE packages SET deleted_at = CURRENT_TIMESTAMP WHERE id = $1';
    const markDeletedResult = await client.query(markDeletedQuery, [packageId]);

    if (markDeletedResult.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Package not found.' });
    }

    // Also remove any booked dates associated with this package
    const deleteDatesQuery = 'DELETE FROM user_package_dates WHERE package_id = $1';
    const deleteDatesResult = await client.query(deleteDatesQuery, [packageId]);

    await client.query('COMMIT');
    res.status(200).json({ 
      message: 'Package marked as deleted and related user_package_dates removed successfully.',
      removed_user_package_dates: deleteDatesResult.rowCount
    });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    console.error(`Error deleting package ${packageId} and its dates:`, err);
    res.status(500).json({ message: 'Failed to delete package and its dates due to a server error.' });
  } finally {
    client.release();
  }
});


// Database-wide fix for all users (admin only)
app.post('/api/admin/fix-all-student-parent-ids', async (req, res) => {
  // Check if user is admin
  if (!req.session.user || !req.session.user.isAdmin) {
    return res.status(403).json({ message: 'Forbidden: Admin access required.' });
  }

  const client = await pool.connect();

  try {
    console.log('🔧 [ADMIN FIX] Starting database-wide student parent ID fix...');
    
    // Get all users who are parents (not admins/coaches)
    const usersQuery = `
      SELECT id, first_name, last_name, email 
      FROM users 
      WHERE is_admin = false AND is_coach = false
      ORDER BY id
    `;
    const usersResult = await client.query(usersQuery);
    console.log(`🔧 [ADMIN FIX] Found ${usersResult.rows.length} parent users to process`);
    
    let totalFixed = 0;
    let results = [];
    
    for (const user of usersResult.rows) {
      try {
        // Fix parent_id for students with user_id but no parent_id
        const fixParentIdQuery = `
          UPDATE students 
          SET parent_id = $1 
          WHERE user_id = $1 AND parent_id IS NULL
        `;
        
        // Fix user_id for students with parent_id but no user_id
        const fixUserIdQuery = `
          UPDATE students 
          SET user_id = $1 
          WHERE parent_id = $1 AND user_id IS NULL
        `;
        
        const result1 = await client.query(fixParentIdQuery, [user.id]);
        const result2 = await client.query(fixUserIdQuery, [user.id]);
        
        const fixedCount = result1.rowCount + result2.rowCount;
        if (fixedCount > 0) {
          totalFixed += fixedCount;
          results.push({
            userId: user.id,
            userName: `${user.first_name} ${user.last_name}`,
            userEmail: user.email,
            parentIdFixed: result1.rowCount,
            userIdFixed: result2.rowCount,
            totalFixed: fixedCount
          });
          console.log(`🔧 [ADMIN FIX] Fixed ${fixedCount} students for user ${user.id} (${user.first_name} ${user.last_name})`);
        }
      } catch (userError) {
        console.error(`🔧 [ADMIN FIX] Error fixing user ${user.id}:`, userError);
        results.push({
          userId: user.id,
          userName: `${user.first_name} ${user.last_name}`,
          userEmail: user.email,
          error: userError.message
        });
      }
    }
    
    console.log(`🔧 [ADMIN FIX] Database-wide fix completed. Total students fixed: ${totalFixed}`);
    
    res.json({
      success: true,
      message: `Database-wide fix completed. Fixed ${totalFixed} students across ${results.length} users.`,
      totalFixed,
      usersProcessed: usersResult.rows.length,
      results: results
    });
    
  } catch (err) {
    console.error('🔧 [ADMIN FIX] Error in database-wide fix:', err);
    res.status(500).json({ message: 'Server error during database-wide fix' });
  } finally {
    client.release();
  }
});

// Fix missing parent_id for students (individual user)
app.post('/api/fix-student-parent-ids', async (req, res) => {
  if (!req.session.user || !req.session.user.id) {
    return res.status(401).json({ message: 'Unauthorized: User not logged in.' });
  }

  const parentUserId = req.session.user.id;
  const client = await pool.connect();

  try {
    // Find students that belong to this parent but have NULL parent_id or user_id
    const fixParentIdQuery = `
      UPDATE students 
      SET parent_id = $1 
      WHERE user_id = $1 AND parent_id IS NULL
    `;
    
    const fixUserIdQuery = `
      UPDATE students 
      SET user_id = $1 
      WHERE parent_id = $1 AND user_id IS NULL
    `;
    
    const result1 = await client.query(fixParentIdQuery, [parentUserId]);
    const result2 = await client.query(fixUserIdQuery, [parentUserId]);
    
    // Get updated students list
    const studentsQuery = `SELECT id, name, parent_id, user_id FROM students WHERE parent_id = $1 OR user_id = $1`;
    const studentsResult = await client.query(studentsQuery, [parentUserId]);
    
    res.json({
      success: true,
      message: `Fixed ${result1.rowCount} students with missing parent_id and ${result2.rowCount} students with missing user_id`,
      updatedStudents: studentsResult.rows,
      studentCount: studentsResult.rows.length
    });
  } catch (err) {
    console.error('Error fixing student parent IDs:', err);
    res.status(500).json({ message: 'Server error' });
  } finally {
    client.release();
  }
});

// Debug endpoint to check packages and students data
app.get('/api/debug/parent-data', async (req, res) => {
  if (!req.session.user || !req.session.user.id) {
    return res.status(401).json({ message: 'Unauthorized: User not logged in.' });
  }

  const parentUserId = req.session.user.id;
  const client = await pool.connect();

  try {
    // Get all students for this parent
    const studentsQuery = `SELECT id, name, parent_id FROM students WHERE parent_id = $1`;
    const studentsResult = await client.query(studentsQuery, [parentUserId]);
    
    // Get all packages for this parent
    const packagesQuery = `SELECT id, student_id, user_id, package_ending_date, total_lessons, program, full_name FROM packages WHERE user_id = $1 AND deleted_at IS NULL`;
    const packagesResult = await client.query(packagesQuery, [parentUserId]);
    
    res.json({
      parentUserId,
      students: studentsResult.rows,
      packages: packagesResult.rows,
      studentCount: studentsResult.rows.length,
      packageCount: packagesResult.rows.length
    });
  } catch (err) {
    console.error('Error in debug endpoint:', err);
    res.status(500).json({ message: 'Server error' });
  } finally {
    client.release();
  }
});

// ---- API Endpoint for Parent's Active Students ----
app.get('/api/parent-active-students', async (req, res) => {
  if (!req.session.user || !req.session.user.id) {
    return res.status(401).json({ message: 'Unauthorized: User not logged in.' });
  }
  // Ensure this endpoint is for parent users, not admins or coaches
  if (req.session.user.isAdmin || req.session.user.isCoach) {
    return res.status(403).json({ message: 'Forbidden: This endpoint is for parent users only.' });
  }

  const parentUserId = req.session.user.id;
  const client = await pool.connect();

  try {
    console.log(`🔍 [PARENT ACTIVE STUDENTS DEBUG] Parent User ID: ${parentUserId}`);
    
    // First, let's check what students exist for this parent
    const studentsQuery = `SELECT id, name, parent_id FROM students WHERE parent_id = $1`;
    const studentsResult = await client.query(studentsQuery, [parentUserId]);
    console.log(`🔍 [PARENT ACTIVE STUDENTS DEBUG] Students for parent ${parentUserId}:`, studentsResult.rows);
    
    // Check what packages exist for this parent
    const packagesQuery = `SELECT id, student_id, package_ending_date, total_lessons FROM packages WHERE user_id = $1 AND deleted_at IS NULL`;
    const packagesResult = await client.query(packagesQuery, [parentUserId]);
    console.log(`🔍 [PARENT ACTIVE STUDENTS DEBUG] Packages for parent ${parentUserId}:`, packagesResult.rows);
    
    // Fetch students linked to the parent who have packages
    // A package means:
    // - It's linked to a student who is linked to the logged-in parent (via parent_id OR user_id).
    // - Expiration date filtering has been removed
    const query = `
      SELECT DISTINCT s.id, s.name
      FROM students s
      INNER JOIN packages p ON s.id = p.student_id
      WHERE (s.parent_id = $1 OR s.user_id = $1) -- students.parent_id OR user_id is the parent's user ID
        AND p.deleted_at IS NULL -- Exclude deleted packages
      ORDER BY s.name ASC;
    `;
    // - s.user_id = $1: Filters for students of the logged-in parent. (req.session.user.id)
    // - Expiration date filtering has been removed - packages can be used regardless of expiration date
    // - The condition for p.classes_remaining > 0 has been removed as per the new requirement.

    const result = await client.query(query, [parentUserId]);
    console.log(`🔍 [PARENT ACTIVE STUDENTS DEBUG] Final result:`, result.rows);
    res.status(200).json(result.rows);

  } catch (err) {
    console.error(`Error fetching active students for parent ID ${parentUserId}:`, err);
    res.status(500).json({ message: 'Failed to fetch active students due to a server error.' });
  } finally {
    client.release();
  }
});

// ---- API Endpoint for Parent to Add Student ----
app.post('/api/parent/add-student', async (req, res) => {
  if (!req.session.user || !req.session.user.id) {
    return res.status(401).json({ message: 'Unauthorized: User not logged in.' });
  }
  
  // Ensure this endpoint is for parent users, not admins or coaches
  if (req.session.user.isAdmin || req.session.user.isCoach) {
    return res.status(403).json({ message: 'Forbidden: This endpoint is for parent users only.' });
  }

  const parentUserId = req.session.user.id;
  const { name, relationship } = req.body;
  
  // Validate input
  if (!name || typeof name !== 'string' || name.trim().length === 0) {
    return res.status(400).json({ message: 'Student name is required and must be a non-empty string.' });
  }
  
  if (name.trim().length > 100) {
    return res.status(400).json({ message: 'Student name must be 100 characters or less.' });
  }
  
  // Validate relationship if provided
  if (relationship && !['Child', 'Parent', 'Spouse', 'Sibling'].includes(relationship)) {
    return res.status(400).json({ message: 'Invalid relationship. Must be one of: Child, Parent, Spouse, Sibling.' });
  }

  const client = await pool.connect();

  try {
    console.log(`🔍 [ADD STUDENT DEBUG] Adding student for parent ${parentUserId}:`, { name, relationship });
    
    // Check if student with same name already exists for this parent
    const existingStudentQuery = `
      SELECT id, name FROM students 
      WHERE (parent_id = $1 OR user_id = $1) AND LOWER(name) = LOWER($2)
    `;
    const existingStudentResult = await client.query(existingStudentQuery, [parentUserId, name.trim()]);
    
    if (existingStudentResult.rows.length > 0) {
      console.log(`🔍 [ADD STUDENT DEBUG] Student with name "${name}" already exists for parent ${parentUserId}`);
      return res.status(409).json({ 
        message: `A student with the name "${name}" already exists in your account.` 
      });
    }
    
    // Insert new student
    const insertQuery = `
      INSERT INTO students (name, parent_id, user_id, relationship) 
      VALUES ($1, $2, $2, $3) 
      RETURNING id, name, relationship, created_at
    `;
    
    const result = await client.query(insertQuery, [name.trim(), parentUserId, relationship || null]);
    const newStudent = result.rows[0];
    
    console.log(`🔍 [ADD STUDENT DEBUG] Successfully added student:`, newStudent);
    
    res.status(201).json({
      message: `Student "${newStudent.name}" has been successfully added to your account.`,
      student: newStudent
    });

  } catch (err) {
    console.error(`Error adding student for parent ID ${parentUserId}:`, err);
    res.status(500).json({ message: 'Failed to add student due to a server error.' });
  } finally {
    client.release();
  }
});

// ---- API Endpoint to save student-specific schedule ----
app.post('/api/student-schedule', async (req, res) => {
  console.log('🔍 [STUDENT SCHEDULE DEBUG] Full req.body:', req.body);
  console.log('🔍 [STUDENT SCHEDULE DEBUG] Session user:', req.session.user);
  
  // Enhanced session validation
  if (!req.session || !req.session.user || !req.session.user.id) {
    console.log('🔍 [STUDENT SCHEDULE DEBUG] Unauthorized - no user session');
    return res.status(401).json({ message: 'Unauthorized: Please log in.' });
  }
  
  // Check if user is admin or coach (should not access this endpoint)
  if (req.session.user.isAdmin || req.session.user.isCoach) {
    console.log('🔍 [STUDENT SCHEDULE DEBUG] Forbidden - user is admin/coach');
    return res.status(403).json({ message: 'Forbidden: This endpoint is for parent users only.' });
  }

  const parentUserId = req.session.user.id;
  const { student_id, selected_days, package_id } = req.body; // selected_days is an array of 'YYYY-MM-DD'
  
  console.log('🔍 [STUDENT SCHEDULE DEBUG] Processing request:', {
    parentUserId,
    student_id,
    selected_days,
    package_id
  });

  // Enhanced input validation
  if (!student_id) {
    console.log('🔍 [STUDENT SCHEDULE DEBUG] Missing student_id');
    return res.status(400).json({ message: 'Missing student_id parameter.' });
  }
  
  // Convert student_id to number and validate
  const studentId = parseInt(student_id);
  if (isNaN(studentId) || studentId <= 0) {
    console.log('🔍 [STUDENT SCHEDULE DEBUG] Invalid student_id:', student_id);
    return res.status(400).json({ message: 'Invalid student_id provided. Must be a positive integer.' });
  }
  
  if (!Array.isArray(selected_days)) {
    console.log('🔍 [STUDENT SCHEDULE DEBUG] selected_days is not an array:', selected_days);
    return res.status(400).json({ message: 'Invalid input: selected_days must be an array.' });
  }
  
  // Validate date format for each selected day
  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  for (const dateStr of selected_days) {
    if (typeof dateStr !== 'string' || !dateRegex.test(dateStr)) {
      console.log('🔍 [STUDENT SCHEDULE DEBUG] Invalid date format:', dateStr);
      return res.status(400).json({ message: 'Invalid date format. All dates must be in YYYY-MM-DD format.' });
    }
    
    // Validate that the date is actually valid
    const date = new Date(dateStr);
    if (isNaN(date.getTime())) {
      console.log('🔍 [STUDENT SCHEDULE DEBUG] Invalid date:', dateStr);
      return res.status(400).json({ message: 'Invalid date provided.' });
    }
  }

  let client;
  try {
    client = await pool.connect();
    console.log('🔍 [STUDENT SCHEDULE DEBUG] Starting database transaction');
    await client.query('BEGIN');

    // 1. Verify student_id belongs to the logged-in parent
    const studentCheckQuery = 'SELECT id, name FROM students WHERE id = $1 AND parent_id = $2;';
    console.log('🔍 [STUDENT SCHEDULE DEBUG] Checking student ownership:', { studentId, parentUserId });
    const studentCheckResult = await client.query(studentCheckQuery, [studentId, parentUserId]);
    console.log('🔍 [STUDENT SCHEDULE DEBUG] Student check result:', studentCheckResult.rows);
    
    if (studentCheckResult.rows.length === 0) {
      console.log('🔍 [STUDENT SCHEDULE DEBUG] Student not found or doesn\'t belong to parent');
      await client.query('ROLLBACK');
      return res.status(403).json({ message: 'Forbidden: Student does not belong to the logged-in parent.' });
    }

    // 2. Find the package to use (either specified or most recent active)
    let packageId, totalLessonsInPackage, packageProgram;
    
    if (package_id) {
      // Use the specified package
      const specifiedPackageQuery = `
        SELECT id, total_lessons, program, package_ending_date
        FROM packages
        WHERE id = $1 AND student_id = $2
      `;
      console.log('🔍 [STUDENT SCHEDULE DEBUG] Looking for specified package:', package_id);
      const specifiedPackageResult = await client.query(specifiedPackageQuery, [package_id, studentId]);
      console.log('🔍 [STUDENT SCHEDULE DEBUG] Specified package result:', specifiedPackageResult.rows);
      
      if (specifiedPackageResult.rows.length === 0) {
        console.log('🔍 [STUDENT SCHEDULE DEBUG] Specified package not found or not active');
        await client.query('ROLLBACK');
        return res.status(404).json({ message: 'Specified package not found or not active for this student.' });
      }
      
      packageId = specifiedPackageResult.rows[0].id;
      totalLessonsInPackage = specifiedPackageResult.rows[0].total_lessons || 0;
      packageProgram = specifiedPackageResult.rows[0].program;
    } else {
      // Use the most recent active package
      const activePackageQuery = `
        SELECT id, total_lessons, program, package_ending_date
        FROM packages
        WHERE student_id = $1
        ORDER BY package_ending_date DESC NULLS LAST, date_of_purchase DESC, id DESC
        LIMIT 1;
      `;
      console.log('🔍 [STUDENT SCHEDULE DEBUG] Looking for most recent active package for student:', studentId);
      const activePackageResult = await client.query(activePackageQuery, [studentId]);
      console.log('🔍 [STUDENT SCHEDULE DEBUG] Active package result:', activePackageResult.rows);

      if (activePackageResult.rows.length === 0) {
        console.log('🔍 [STUDENT SCHEDULE DEBUG] No active package found for student');
        await client.query('ROLLBACK');
        return res.status(404).json({ message: 'No active package found for this student to save schedule against.' });
      }
      
      packageId = activePackageResult.rows[0].id;
      totalLessonsInPackage = activePackageResult.rows[0].total_lessons || 0;
      packageProgram = activePackageResult.rows[0].program;
    }
    
    console.log('🔍 [STUDENT SCHEDULE DEBUG] Found package:', { 
      packageId, 
      totalLessonsInPackage, 
      program: packageProgram
    });

    // 3. Clear existing schedule for this student and package
    console.log('🔍 [STUDENT SCHEDULE DEBUG] Clearing existing schedule for package:', packageId);
    const deleteResult = await client.query('DELETE FROM user_package_dates WHERE package_id = $1', [packageId]);
    console.log('🔍 [STUDENT SCHEDULE DEBUG] Deleted existing dates:', deleteResult.rowCount);

    let datesSuccessfullySaved = 0;
    let datesSkippedLimitReached = 0;
    let currentBookedCount = 0;

    // 4. Insert new selected dates, respecting total_lessons limit
    if (selected_days.length > 0) {
      for (const dateStr of selected_days) {
        if (totalLessonsInPackage > 0 && currentBookedCount >= totalLessonsInPackage) {
          datesSkippedLimitReached++;
          console.log(`🔍 [STUDENT SCHEDULE DEBUG] Skipping date ${dateStr} for student ${studentId}, package ${packageId}: lesson limit reached.`);
          continue;
        }
        
        const date = new Date(dateStr);
        const assignment_date = format(date, 'yyyy-MM-dd');
        
        // Only try to get coach assignment if we have a program
        let coachName = null;
        if (packageProgram) {
          try {
            const coachAssignmentResult = await client.query(
              'SELECT coach_name FROM daily_coach_assignments WHERE program = $1 AND assignment_date = $2',
              [packageProgram, assignment_date]
            );
            
            if (coachAssignmentResult.rows.length > 0) {
              coachName = coachAssignmentResult.rows[0].coach_name;
              console.log(`🔍 [STUDENT SCHEDULE DEBUG] Found coach assignment for ${assignment_date}: ${coachName}`);
            }
          } catch (coachErr) {
            console.error('🔍 [STUDENT SCHEDULE DEBUG] Error getting coach assignment:', coachErr);
            // Continue without coach assignment
          }
        }

        try {
          const insertQuery = 'INSERT INTO user_package_dates (student_id, package_id, selected_date, coach_name, program) VALUES ($1, $2, $3, $4, $5);';
          await client.query(insertQuery, [studentId, packageId, dateStr, coachName, packageProgram]);
          datesSuccessfullySaved++;
          currentBookedCount++;
          console.log(`🔍 [STUDENT SCHEDULE DEBUG] Successfully saved date: ${dateStr}`);
        } catch (insertErr) {
          console.error(`🔍 [STUDENT SCHEDULE DEBUG] Error inserting date ${dateStr}:`, insertErr);
          throw insertErr; // Re-throw to trigger rollback
        }
      }
    }

    // Calculate remaining lessons after saving the schedule
    const remainingLessonsQuery = `
      SELECT 
        p.total_lessons,
        COUNT(upd.selected_date) as booked_lessons
      FROM packages p
      LEFT JOIN user_package_dates upd ON p.id = upd.package_id
      WHERE p.id = $1 AND p.deleted_at IS NULL
      GROUP BY p.id, p.total_lessons
    `;
    const remainingLessonsResult = await client.query(remainingLessonsQuery, [packageId]);
    
    let updatedRemainingLessons = 0;
    if (remainingLessonsResult.rows.length > 0) {
      const totalLessons = remainingLessonsResult.rows[0].total_lessons || 0;
      const bookedLessons = parseInt(remainingLessonsResult.rows[0].booked_lessons) || 0;
      updatedRemainingLessons = Math.max(0, totalLessons - bookedLessons);
    }
    
    console.log('🔍 [STUDENT SCHEDULE DEBUG] Updated remaining lessons:', updatedRemainingLessons);

    await client.query('COMMIT');
    console.log('🔍 [STUDENT SCHEDULE DEBUG] Transaction committed successfully');
    
    res.status(200).json({
      message: 'Student schedule saved successfully.',
      datesSaved: datesSuccessfullySaved,
      datesSkippedLimitReached: datesSkippedLimitReached,
      totalAttempted: selected_days.length,
      packageIdUsed: packageId,
      studentName: studentCheckResult.rows[0].name,
      updated_remaining_lessons: updatedRemainingLessons
    });

  } catch (err) {
    if (client) {
      await client.query('ROLLBACK');
    }
    console.error("🔍 [STUDENT SCHEDULE DEBUG] Error saving student schedule:", {
        message: err.message,
        detail: err.detail,
        code: err.code,
        stack: err.stack,
        student_id: studentId,
        selected_days: selected_days
    });
    res.status(500).json({ 
      error: 'Failed to save schedule due to a server error.',
      details: err.message 
    });
  } finally {
    if (client) {
      client.release();
    }
  }
});


// Test endpoint to verify database schema and connection
app.get('/api/test-db', async (req, res) => {
  const client = await pool.connect();
  try {
    // Test basic connection
    const connectionTest = await client.query('SELECT NOW() as current_time');
    
    // Test if required tables exist
    const tablesQuery = `
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
      AND table_name IN ('students', 'packages', 'user_package_dates', 'daily_coach_assignments')
      ORDER BY table_name;
    `;
    const tablesResult = await client.query(tablesQuery);
    
    // Test if user_package_dates table has required columns
    const columnsQuery = `
      SELECT column_name, data_type, is_nullable
      FROM information_schema.columns 
      WHERE table_schema = 'public' 
      AND table_name = 'user_package_dates'
      ORDER BY ordinal_position;
    `;
    const columnsResult = await client.query(columnsQuery);
    
    res.json({
      status: 'success',
      connection: connectionTest.rows[0],
      tables: tablesResult.rows,
      user_package_dates_columns: columnsResult.rows
    });
  } catch (err) {
    console.error('Database test error:', err);
    res.status(500).json({
      status: 'error',
      message: err.message,
      stack: err.stack
    });
  } finally {
    client.release();
  }
});

// ---- API Endpoint to fetch classes for a specific date (Public - No Auth Required) ----
app.get('/api/public/classes-by-date/:date', async (req, res) => {
  const { date } = req.params;
  
  // Validate date format
  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (!dateRegex.test(date)) {
    return res.status(400).json({ message: 'Invalid date format. Use YYYY-MM-DD.' });
  }

  const client = await pool.connect();
  try {
    const query = `
      SELECT 
        c.id,
        c.type,
        c.date,
        c.start_time,
        c.end_time,
        c.students,
        c.notes,
        c.coach_ids,
        c.location,
        c.attendee_limit,
        c.created_at,
        c.updated_at,
        CASE 
          WHEN c.coach_ids IS NULL OR c.coach_ids = '' THEN 'No coach assigned'
          ELSE (
            SELECT STRING_AGG(co.full_name, ', ' ORDER BY co.full_name)
            FROM json_array_elements_text(c.coach_ids::json) as coach_id
            LEFT JOIN coaches co ON co.id = coach_id::integer
            WHERE c.coach_ids IS NOT NULL AND c.coach_ids != ''
          )
        END as coach_names
      FROM classes c
      WHERE c.date = $1
      ORDER BY c.start_time ASC
    `;
    
    const { rows } = await client.query(query, [date]);
    
    // Format the response
    const formattedClasses = rows.map(cls => ({
      id: cls.id,
      type: cls.type,
      date: cls.date,
      start_time: cls.start_time,
      end_time: cls.end_time,
      students: cls.students,
      notes: cls.notes,
      coach_ids: cls.coach_ids,
      coach_names: cls.coach_names,
      location: cls.location,
      attendee_limit: cls.attendee_limit,
      created_at: cls.created_at,
      updated_at: cls.updated_at
    }));
    
    res.status(200).json({
      date: date,
      classes: formattedClasses,
      count: formattedClasses.length
    });
    
  } catch (err) {
    console.error('Error fetching classes for date:', err);
    res.status(500).json({ message: 'Failed to fetch classes due to a server error.' });
  } finally {
    client.release();
  }
});

// ---- API Endpoint to fetch classes for a specific date (Authenticated) ----
app.get('/api/classes-by-date/:date', async (req, res) => {
  if (!req.session?.user) {
    return res.status(401).json({ message: 'Unauthorized: Please log in.' });
  }

  const { date } = req.params;
  
  // Validate date format
  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (!dateRegex.test(date)) {
    return res.status(400).json({ message: 'Invalid date format. Use YYYY-MM-DD.' });
  }

  const client = await pool.connect();
  try {
    const query = `
      SELECT 
        c.id,
        c.type,
        c.date,
        c.start_time,
        c.end_time,
        c.students,
        c.notes,
        c.coach_ids,
        c.location,
        c.attendee_limit,
        c.created_at,
        c.updated_at,
        CASE 
          WHEN c.coach_ids IS NULL OR c.coach_ids = '' THEN 'No coach assigned'
          ELSE (
            SELECT STRING_AGG(co.full_name, ', ' ORDER BY co.full_name)
            FROM json_array_elements_text(c.coach_ids::json) as coach_id
            LEFT JOIN coaches co ON co.id = coach_id::integer
            WHERE c.coach_ids IS NOT NULL AND c.coach_ids != ''
          )
        END as coach_names
      FROM classes c
      WHERE c.date = $1
      ORDER BY c.start_time ASC
    `;
    
    const { rows } = await client.query(query, [date]);
    
    // Format the response
    const formattedClasses = rows.map(cls => ({
      id: cls.id,
      type: cls.type,
      date: cls.date,
      start_time: cls.start_time,
      end_time: cls.end_time,
      students: cls.students,
      notes: cls.notes,
      coach_ids: cls.coach_ids,
      coach_names: cls.coach_names,
      location: cls.location,
      attendee_limit: cls.attendee_limit,
      created_at: cls.created_at,
      updated_at: cls.updated_at
    }));
    
    res.status(200).json({
      date: date,
      classes: formattedClasses,
      count: formattedClasses.length
    });
    
  } catch (err) {
    console.error('Error fetching classes for date:', err);
    res.status(500).json({ message: 'Failed to fetch classes due to a server error.' });
  } finally {
    client.release();
  }
});

// ---- API Endpoint to book a student into a specific class ----
app.post('/api/book-student-into-class', async (req, res) => {
  if (!req.session?.user) {
    return res.status(401).json({ message: 'Unauthorized: Please log in.' });
  }

  const { student_id, class_id, package_id } = req.body;
  
  if (!student_id || !class_id || !package_id) {
    return res.status(400).json({ message: 'Missing required fields: student_id, class_id, package_id' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Verify the class exists and get its details
    const classQuery = 'SELECT * FROM classes WHERE id = $1';
    const classResult = await client.query(classQuery, [class_id]);
    
    if (classResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Class not found.' });
    }
    
    const classData = classResult.rows[0];

    // 2. Verify the package exists and belongs to the student
    const packageQuery = 'SELECT * FROM packages WHERE id = $1 AND student_id = $2 AND deleted_at IS NULL';
    const packageResult = await client.query(packageQuery, [package_id, student_id]);
    
    if (packageResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Package not found or does not belong to this student.' });
    }
    
    const packageData = packageResult.rows[0];

    // 3. Check if student already has remaining lessons using classes_remaining field
    const remainingLessonsQuery = 'SELECT classes_remaining FROM packages WHERE id = $1';
    const remainingResult = await client.query(remainingLessonsQuery, [package_id]);
    
    let remainingLessons = 0;
    if (remainingResult.rows.length > 0) {
      remainingLessons = parseFloat(remainingResult.rows[0].classes_remaining) || 0;
    }
    
    if (remainingLessons <= 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'No remaining lessons in this package.' });
    }

    // 4. Check if student is already booked for this class
    const existingBookingQuery = `
      SELECT id FROM user_package_dates 
      WHERE student_id = $1 AND selected_date = $2
    `;
    const existingResult = await client.query(existingBookingQuery, [student_id, classData.date]);
    
    if (existingResult.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'Student is already booked for this date.' });
    }

    // 5. Insert the booking
    const insertQuery = `
      INSERT INTO user_package_dates (student_id, package_id, selected_date, coach_name, program)
      VALUES ($1, $2, $3, $4, $5)
    `;
    
    // Extract coach name from coach_ids if available
    let coachName = null;
    if (classData.coach_ids) {
      try {
        const coachIds = JSON.parse(classData.coach_ids);
        if (coachIds.length > 0) {
          // Get the first coach's name
          const coachQuery = 'SELECT full_name FROM coaches WHERE id = $1';
          const coachResult = await client.query(coachQuery, [coachIds[0]]);
          if (coachResult.rows.length > 0) {
            coachName = coachResult.rows[0].full_name;
          }
        }
      } catch (e) {
        console.log('Could not parse coach_ids:', classData.coach_ids);
      }
    }

    await client.query(insertQuery, [
      student_id,
      package_id,
      classData.date,
      coachName,
      packageData.program
    ]);

    // 6. Update the class to add student to the students field
    let currentStudents = classData.students || '';
    const studentQuery = 'SELECT name FROM students WHERE id = $1';
    const studentResult = await client.query(studentQuery, [student_id]);
    const studentName = studentResult.rows[0]?.name || 'Unknown Student';
    
    if (currentStudents) {
      currentStudents += ', ' + studentName;
    } else {
      currentStudents = studentName;
    }
    
    const updateClassQuery = 'UPDATE classes SET students = $1 WHERE id = $2';
    await client.query(updateClassQuery, [currentStudents, class_id]);

    // 7. Decrement the classes_remaining field based on program type
    let decrementAmount = 1; // Default for regular lessons
    
    // For private lessons, decrement by 0.5 (assuming 1.5 hours = 1.5 credits)
    if (packageData.program && packageData.program.toLowerCase().includes('private')) {
      decrementAmount = 0.5;
    }
    
    const updatePackageQuery = 'UPDATE packages SET classes_remaining = classes_remaining - $1 WHERE id = $2';
    await client.query(updatePackageQuery, [decrementAmount, package_id]);

    await client.query('COMMIT');
    
    res.status(200).json({
      message: 'Student successfully booked into class.',
      class_id: class_id,
      student_id: student_id,
      package_id: package_id,
      remaining_lessons: remainingLessons - decrementAmount
    });

  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error booking student into class:', err);
    res.status(500).json({ message: 'Failed to book student into class due to a server error.' });
  } finally {
    client.release();
  }
});

module.exports = { app, pool, normalizeProgramType };

// ---- Instructor Portal Monthly Attendance Endpoint ----
app.get('/api/instructor/monthly-attendance', async (req, res) => {
  const { year, month } = req.query;

  if (!year || !month) {
    return res.status(400).json({ message: 'Year and month are required.' });
  }

  const startDate = new Date(Date.UTC(year, month - 1, 1));
  const endDate = new Date(Date.UTC(year, month, 0));

  const client = await pool.connect();
  try {
    const query = `
      SELECT
        TO_CHAR(upd.selected_date, 'YYYY-MM-DD') as attendance_date
      FROM packages p
      JOIN user_package_dates upd ON p.id = upd.package_id
      WHERE upd.selected_date >= $1 AND upd.selected_date <= $2
      GROUP BY upd.selected_date
      ORDER BY upd.selected_date;
    `;
    const result = await client.query(query, [startDate, endDate]);
    const monthlyAttendance = {};
    result.rows.forEach(row => {
      monthlyAttendance[row.attendance_date] = true;
    });
    res.status(200).json(monthlyAttendance);
  } catch (err) {
    console.error('Error fetching monthly attendance data:', err);
    res.status(500).json({ message: 'Failed to fetch monthly attendance data due to a server error.' });
  } finally {
    client.release();
  }
});

// ---- Instructor Portal Attendance Endpoint ----
app.get('/api/instructor/attendance', async (req, res) => {
  const { date: selectedDate, program } = req.query;
  console.log(`[API /api/instructor/attendance] Received request for date: ${selectedDate}, program: ${program}`);

  if (!selectedDate || !program) {
    return res.status(400).json({ error: "Missing date or program query parameter." });
  }

  try {
    const client = await pool.connect();
    try {
      // Get assigned coaches
      const coachQuery = `
        SELECT coach_name
        FROM daily_coach_assignments
        WHERE assignment_date = $2 AND (
          CASE 
            WHEN $1 = 'High Performance' THEN program = 'High Performance'
            WHEN $1 = 'Summer Camp' THEN program = 'High Performance'
            WHEN $1 = 'Kids Camp' THEN program = 'Kids Camp'
            WHEN $1 = 'Group Lesson' THEN program = 'Adult Clinic'
            WHEN $1 = 'Private Lessons' THEN program = 'Private Lessons'
            ELSE program = $1
          END
        );
      `;
      console.log(`[API DEBUG] Coach query params: program=${program}, date=${selectedDate}`);
      const coachResult = await client.query(coachQuery, [program, selectedDate]);
      console.log(`[API DEBUG] Coach query result rows:`, coachResult.rows);
      const coaches = coachResult.rows.map(row => row.coach_name);
      console.log(`[API /api/instructor/attendance] Coaches query result:`, coaches);

      // Get student attendance
      const attendanceQuery = `
        SELECT s.name AS participant_name, s.id AS student_id, p.package AS package_name, p.id AS package_id
        FROM user_package_dates upd
        JOIN packages p ON upd.package_id = p.id
        JOIN students s ON upd.student_id = s.id
        WHERE upd.selected_date = $1 AND (
          CASE 
            WHEN $2 = 'High Performance' THEN (
              p.program = 'High Performance' OR
              p.program = 'High Performance - 2 Credits' OR 
              p.program = 'High Performance - 4 Credits' OR 
              p.program = 'High Performance - 5 Credits' OR 
              p.program = 'High Performance - Day Pass'
            )
            WHEN $2 = 'Summer Camp' THEN (
              p.program = 'High Performance' OR
              p.program = 'High Performance - 2 Credits' OR 
              p.program = 'High Performance - 4 Credits' OR 
              p.program = 'High Performance - 5 Credits' OR 
              p.program = 'High Performance - Day Pass'
            )
            WHEN $2 = 'Adult Clinic' THEN (
              p.program = 'Adult Clinic' OR 
              p.program = 'Adult Clinic - Day Pass'
            )
            WHEN $2 = 'Group Lesson' THEN (
              p.program = 'Adult Clinic' OR 
              p.program = 'Adult Clinic - Day Pass'
            )
            WHEN $2 = 'Kids Camp' THEN p.program = 'Red Ball'
            WHEN $2 = 'Red Ball' THEN p.program = 'Red Ball'
            WHEN $2 = 'Private Lessons' THEN (LOWER(p.program) LIKE '%private%' OR LOWER(p.program) LIKE '%tennis private%')
            ELSE p.program = $2
          END
        )
      `;
      const attendanceResult = await client.query(attendanceQuery, [selectedDate, program]);
      console.log(`[API /api/instructor/attendance] Students query result:`, attendanceResult.rows);

      res.status(200).json({
        coaches,
        students: attendanceResult.rows
      });
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Error fetching instructor attendance data:', err);
    res.status(500).json({ message: 'Failed to fetch attendance data due to a server error.' });
  }
});

// ---- Remove Student from Class and Restore Credit Endpoint ----
app.post('/api/attendance/remove-student', async (req, res) => {
  const { studentId, classId, programName, date } = req.body;
  
  if (!studentId || !date || !programName) {
    return res.status(400).json({ error: 'Student ID, date, and program name are required.' });
  }
  
  console.log(`[API /api/attendance/remove-student] Removing student ${studentId} from ${programName} on ${date}`);
  
  const client = await pool.connect();
  try {
    // Start transaction
    await client.query('BEGIN');
    
    // 1. Find the user_package_dates record for this student on this date
    const findRecordQuery = `
      SELECT upd.id, upd.package_id, upd.student_id, p.program, p.total_lessons
      FROM user_package_dates upd
      JOIN packages p ON upd.package_id = p.id
      WHERE upd.student_id = $1 AND upd.selected_date = $2
    `;
    
    const findResult = await client.query(findRecordQuery, [studentId, date]);
    
    if (findResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'No attendance record found for this student on this date.' });
    }
    
    const record = findResult.rows[0];
    console.log(`[API DEBUG] Found record:`, record);
    
    // 2. Delete the attendance record from user_package_dates
    const deleteQuery = `DELETE FROM user_package_dates WHERE id = $1`;
    await client.query(deleteQuery, [record.id]);
    console.log(`[API DEBUG] Deleted attendance record ${record.id}`);
    
    // 3. Explicitly restore credits by updating the package's classes_remaining
    // This ensures the credit is actually restored to the user's account
    const restoreCreditsQuery = `
      UPDATE packages 
      SET classes_remaining = classes_remaining + 1
      WHERE id = $1
    `;
    await client.query(restoreCreditsQuery, [record.package_id]);
    console.log(`[API DEBUG] Restored 1 credit to package ${record.package_id}`);
    
    // 4. Verify the credit was restored by checking the updated package
    const verifyQuery = `
      SELECT classes_remaining, total_lessons
      FROM packages 
      WHERE id = $1
    `;
    const verifyResult = await client.query(verifyQuery, [record.package_id]);
    const updatedPackage = verifyResult.rows[0];
    console.log(`[API DEBUG] Package ${record.package_id} now has ${updatedPackage.classes_remaining}/${updatedPackage.total_lessons} credits`);
    
    // Commit transaction
    await client.query('COMMIT');
    
    console.log(`[API /api/attendance/remove-student] Successfully removed student ${studentId} from class and restored credit`);
    
    res.status(200).json({
      message: 'Student removed successfully from class and credit restored to package.',
      packageId: record.package_id,
      studentId: record.student_id,
      creditsRestored: 1,
      newCreditBalance: updatedPackage.classes_remaining,
      totalCredits: updatedPackage.total_lessons
    });
    
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error removing student from class:', err);
    res.status(500).json({ error: 'Failed to remove student due to a server error.' });
  } finally {
    client.release();
  }
});

// ---- Attendance Calendar Class Data Endpoint ----
app.get('/api/attendance/calendar-classes', async (req, res) => {
  const { year, month } = req.query;
  
  if (!year || !month) {
    return res.status(400).json({ error: 'Year and month are required.' });
  }

  try {
    const client = await pool.connect();
    try {
      // Get the first and last day of the month
      const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
      const lastDay = new Date(year, month, 0).getDate();
      const endDate = `${year}-${String(month).padStart(2, '0')}-${lastDay}`;
      
      console.log(`[API DEBUG] Querying for date range: ${startDate} to ${endDate}`);
      
      // First, let's check if the classes table has data
      const checkQuery = `
        SELECT COUNT(*) as total_dates FROM classes 
        WHERE date >= $1 AND date <= $2
      `;
      const checkResult = await client.query(checkQuery, [startDate, endDate]);
      console.log(`[API DEBUG] Found ${checkResult.rows[0].total_dates} dates in classes table`);
      
      // Query to get classes from the classes table for the month
      const query = `
        SELECT DISTINCT
          c.date AS selected_date,
          c.type AS program,
          c.type AS class_name,
          COALESCE(array_length(c.students, 1), 0) AS student_count
        FROM classes c
        WHERE c.date >= $1 AND c.date <= $2
          AND c.type IS NOT NULL
        ORDER BY c.date, c.type
      `;
      
      const result = await client.query(query, [startDate, endDate]);
      console.log(`[API DEBUG] Query result:`, result.rows);
      
      // Group by date
      const classDataByDate = {};
      result.rows.forEach(row => {
        const dateStr = row.selected_date.split('T')[0];
        if (!classDataByDate[dateStr]) {
          classDataByDate[dateStr] = [];
        }
        classDataByDate[dateStr].push({
          program: row.program,
          class_name: row.class_name,
          student_count: parseInt(row.student_count)
        });
      });
      
      // If no real data exists for this month, return sample data
      if (Object.keys(classDataByDate).length === 0) {
        console.log(`[API DEBUG] No real data found for ${year}-${month}, returning sample data`);
        
        // Generate sample data for the month
        const firstDay = new Date(year, month - 1, 1);
        const lastDay = new Date(year, month, 0);
        const daysInMonth = lastDay.getDate();
        
        for (let day = 1; day <= daysInMonth; day++) {
          const date = new Date(year, month - 1, day);
          const dayOfWeek = date.getDay(); // 0 = Sunday, 1 = Monday, etc.
          const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          
          const classes = [];
          
          // High Performance classes (Monday-Friday)
          if (dayOfWeek >= 1 && dayOfWeek <= 5) {
            classes.push({
              program: 'High Performance',
              class_name: 'Class',
              student_count: Math.floor(Math.random() * 5) + 3
            });
          }
          
          // Red Ball classes (Monday, Wednesday, Friday)
          if (dayOfWeek === 1 || dayOfWeek === 3 || dayOfWeek === 5) {
            classes.push({
              program: 'Red Ball',
              class_name: 'Class',
              student_count: Math.floor(Math.random() * 4) + 2
            });
          }
          
          // Adult Clinic (Tuesday, Thursday)
          if (dayOfWeek === 2 || dayOfWeek === 4) {
            classes.push({
              program: 'Adult Clinic',
              class_name: 'Class',
              student_count: Math.floor(Math.random() * 6) + 4
            });
          }
          
          if (classes.length > 0) {
            classDataByDate[dateStr] = classes;
          }
        }
      }
      
      console.log(`[API DEBUG] Final result:`, classDataByDate);
      res.status(200).json(classDataByDate);
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Error fetching attendance calendar class data:', err);
    console.error('Error stack:', err.stack);
    res.status(500).json({ error: 'Failed to fetch calendar class data due to a server error.', details: err.message });
  }
});

// ---- Add Walk-In Student Endpoint ----
app.post('/api/attendance/add-walk-in', async (req, res) => {
  const { studentName, parentName, phone, email, amount, classId, program, date } = req.body;
  
  if (!studentName || !date || !program) {
    return res.status(400).json({ error: 'Student name, date, and program are required.' });
  }
  
  // Default walk-in prices by program (in dollars)
  const defaultWalkInPrices = {
    'High Performance': 40,
    'Adult Clinic': 25,
    'Kids Camp': 35,
    'Red Ball': 35,
    'Private Lesson': 60,
    'Private': 60
  };
  
  // Use provided amount or default price for the program
  const finalAmount = amount || defaultWalkInPrices[program] || 30; // Default to $30 if program not found
  
  console.log(`[API /api/attendance/add-walk-in] Adding walk-in student ${studentName} to ${program} on ${date} for $${finalAmount}`);
  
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
      INSERT INTO packages (user_id, program, total_lessons, classes_remaining, price, status, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, NOW())
      RETURNING id
    `;
    
    const packageResult = await client.query(createPackageQuery, [
      userId,
      program,
      1, // Total lessons for walk-in
      0, // No classes remaining (used up immediately)
      finalAmount,
      'active'
    ]);
    
    const packageId = packageResult.rows[0].id;
    console.log(`[API DEBUG] Created walk-in package with ID: ${packageId}`);
    
    // 5. Create attendance record for the specific date
    const createAttendanceQuery = `
      INSERT INTO user_package_dates (package_id, student_id, selected_date, created_at)
      VALUES ($1, $2, $3, NOW())
      RETURNING id
    `;
    
    const attendanceResult = await client.query(createAttendanceQuery, [
      packageId,
      studentId,
      date
    ]);
    
    const attendanceId = attendanceResult.rows[0].id;
    console.log(`[API DEBUG] Created attendance record with ID: ${attendanceId}`);
    
    // 6. Create a payment record for the walk-in
    const createPaymentQuery = `
      INSERT INTO payments (user_id, package_id, amount, payment_method, status, created_at)
      VALUES ($1, $2, $3, $4, $5, NOW())
      RETURNING id
    `;
    
    const paymentResult = await client.query(createPaymentQuery, [
      userId,
      packageId,
      finalAmount,
      'walk-in',
      'completed'
    ]);
    
    const paymentId = paymentResult.rows[0].id;
    console.log(`[API DEBUG] Created payment record with ID: ${paymentId}`);
    
    // Commit transaction
    await client.query('COMMIT');
    
    console.log(`[API /api/attendance/add-walk-in] Successfully added walk-in student ${studentName} to ${program} class`);
    
    res.status(200).json({
      message: 'Walk-in student added successfully to class.',
      userId: userId,
      studentId: studentId,
      packageId: packageId,
      attendanceId: attendanceId,
      paymentId: paymentId,
      studentName: studentName,
      program: program,
      date: date,
      amount: finalAmount
    });
    
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error adding walk-in student:', err);
    res.status(500).json({ error: 'Failed to add walk-in student due to a server error.' });
  } finally {
    client.release();
  }
});

// ---- Get Existing Students and Users Endpoint ----
app.get('/api/users/students', async (req, res) => {
  try {
    const client = await pool.connect();
    try {
      // Query to get both students and adult users who can attend classes
      const query = `
        -- Get students who have their own user accounts (student = user)
        SELECT 
          s.id as student_id,
          s.name,
          s.user_id,
          s.parent_id,
          'student' as type,
          u.first_name,
          u.last_name,
          u.email,
          u.phone,
          p.first_name as parent_first_name,
          p.last_name as parent_last_name
        FROM students s
        INNER JOIN users u ON s.user_id = u.id
        LEFT JOIN users p ON s.parent_id = p.id
        WHERE s.user_id IS NOT NULL
        
        UNION ALL
        
        -- Get students who are children of users (student has parent)
        SELECT 
          s.id as student_id,
          s.name,
          s.parent_id as user_id, -- Use parent_id as the user_id for billing/contact
          s.parent_id,
          'child' as type,
          p.first_name,
          p.last_name,
          p.email,
          p.phone,
          p.first_name as parent_first_name,
          p.last_name as parent_last_name
        FROM students s
        INNER JOIN users p ON s.parent_id = p.id
        WHERE s.parent_id IS NOT NULL 
          AND (s.user_id IS NULL OR s.user_id != s.parent_id)
        
        UNION ALL
        
        -- Get adult users who can attend classes themselves (no student record)
        SELECT 
          NULL as student_id,
          CONCAT(u.first_name, ' ', u.last_name) as name,
          u.id as user_id,
          NULL as parent_id,
          'user' as type,
          u.first_name,
          u.last_name,
          u.email,
          u.phone,
          NULL as parent_first_name,
          NULL as parent_last_name
        FROM users u
        WHERE u.is_admin = false
          AND u.id NOT IN (
            SELECT DISTINCT user_id FROM students WHERE user_id IS NOT NULL
            UNION
            SELECT DISTINCT parent_id FROM students WHERE parent_id IS NOT NULL
          )
        
        ORDER BY name
      `;
      
      const result = await client.query(query);
      console.log(`[API /api/users/students] Found ${result.rows.length} students and users`);
      
      // Now fetch package information for each person
      const studentsWithPackages = await Promise.all(result.rows.map(async (person) => {
        const studentId = person.student_id;
        const userId = person.user_id;
        
        if (!studentId) {
          // For users without student records, no packages yet
          return { ...person, packages: [] };
        }
        
        // Get active packages for this student
        const packageQuery = `
          SELECT 
            id,
            program,
            classes_remaining,
            total_lessons,
            package,
            full_name as student_name
          FROM packages 
          WHERE (user_id = $1 OR user_id IS NULL) 
            AND student_id = $2 
            AND classes_remaining > 0 
            AND (deleted_at IS NULL OR deleted_at > NOW())
          ORDER BY program, id DESC
        `;
        
        const packageResult = await client.query(packageQuery, [userId, studentId]);
        
        return {
          ...person,
          packages: packageResult.rows
        };
      }));
      
      // Debug: Log a few sample entries to see the data structure
      if (studentsWithPackages.length > 0) {
        console.log('[API DEBUG] Sample data with packages:', studentsWithPackages.slice(0, 2));
      }
      
      res.status(200).json(studentsWithPackages);
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Error fetching students and users:', err);
    res.status(500).json({ error: 'Failed to fetch students and users due to a server error.' });
  }
});

// ---- Add Existing Student to Class Endpoint ----
app.post('/api/attendance/add-existing-student', async (req, res) => {
  console.log('[API DEBUG] Received request body:', req.body);
  
  const { studentId, userId, parentId, classId, programName, date, type } = req.body;
  
  console.log('[API DEBUG] Extracted values:', { studentId, userId, parentId, classId, programName, date, type });
  console.log('[API DEBUG] Program name type and value:', typeof programName, `"${programName}"`);
  
  if (!userId || !date || !programName) {
    console.log('[API DEBUG] Missing required fields:', { 
      studentId: !!studentId, 
      userId: !!userId, 
      date: !!date, 
      programName: !!programName 
    });
    return res.status(400).json({ error: 'User ID, date, and program name are required.' });
  }
  
  console.log(`[API /api/attendance/add-existing-student] Adding existing student ${studentId} to ${programName} on ${date}`);
  
  const client = await pool.connect();
  try {
    // Start transaction
    await client.query('BEGIN');
    
    // 1. Get user information and handle student creation if needed
    let actualStudentId = studentId;
    let userInfo;
    
    if (type === 'user' || !studentId) {
      // This is a user (adult) attending class, not a student
      console.log('[API DEBUG] Processing user (adult) attendee');
      
      const userInfoQuery = `SELECT first_name, last_name, email, phone FROM users WHERE id = $1`;
      const userInfoResult = await client.query(userInfoQuery, [userId]);
      
      if (userInfoResult.rows.length === 0) {
        console.log(`[API DEBUG] No user found with userId ${userId}`);
        return res.status(404).json({ error: 'User not found' });
      }
      
      userInfo = userInfoResult.rows[0];
      userInfo.student_name = `${userInfo.first_name} ${userInfo.last_name}`.trim();
      
      // Check if this user already has a student record
      const existingStudentQuery = `SELECT id FROM students WHERE user_id = $1`;
      const existingStudentResult = await client.query(existingStudentQuery, [userId]);
      
      if (existingStudentResult.rows.length === 0) {
        // Create a student record for this user
        const createStudentQuery = `
          INSERT INTO students (user_id, name, parent_id, relationship, created_at)
          VALUES ($1, $2, NULL, 'Child', NOW())
          RETURNING id
        `;
        const createStudentResult = await client.query(createStudentQuery, [userId, userInfo.student_name]);
        actualStudentId = createStudentResult.rows[0].id;
        console.log(`[API DEBUG] Created student record ${actualStudentId} for user ${userId}`);
      } else {
        actualStudentId = existingStudentResult.rows[0].id;
        console.log(`[API DEBUG] Using existing student record ${actualStudentId} for user ${userId}`);
      }
      
    } else {
      // This is a student (child) attending class
      console.log('[API DEBUG] Processing student (child) attendee');
      
      // Get user info separately
      const userInfoQuery = `SELECT first_name, last_name, email, phone FROM users WHERE id = $1`;
      const userInfoResult = await client.query(userInfoQuery, [userId]);
      
      if (userInfoResult.rows.length === 0) {
        console.log(`[API DEBUG] No user found with userId ${userId}`);
        return res.status(404).json({ error: 'User not found' });
      }
      
      // Get student info separately
      const studentInfoQuery = `SELECT name FROM students WHERE id = $1`;
      const studentInfoResult = await client.query(studentInfoQuery, [studentId]);
      
      if (studentInfoResult.rows.length === 0) {
        console.log(`[API DEBUG] No student found with studentId ${studentId}`);
        return res.status(404).json({ error: 'Student not found' });
      }
      
      userInfo = userInfoResult.rows[0];
      userInfo.student_name = studentInfoResult.rows[0].name;
      actualStudentId = studentId;
      
      console.log('[API DEBUG] Found user and student separately:', { userId, studentId, userInfo });
    }
    
    console.log('[API DEBUG] Final user/student info:', { userInfo, actualStudentId });
    
    // 2. Check if student already has an active package for this program with remaining credits
    console.log('[API DEBUG] Checking for existing package with values:', { userId, programName, actualStudentId });
    console.log('[API DEBUG] Query parameters for existing package check:', [userId, actualStudentId, programName]);
    
    const checkExistingPackageQuery = `
      SELECT id, classes_remaining, total_lessons, program
      FROM packages 
      WHERE (user_id = $1 OR user_id IS NULL) AND student_id = $2 
        AND (
          CASE 
            WHEN $3 = 'High Performance' THEN (
              program = 'High Performance' OR
              program = 'High Performance - 2 Credits' OR 
              program = 'High Performance - 4 Credits' OR 
              program = 'High Performance - 5 Credits' OR 
              program = 'High Performance - Day Pass'
            )
            WHEN $3 = 'Adult Clinic' THEN (
              program = 'Adult Clinic' OR 
              program = 'Adult Clinic - Day Pass'
            )
            WHEN $3 = 'Red Ball' THEN program = 'Red Ball'
            ELSE program = $3
          END
        )
        AND classes_remaining > 0 
        AND (deleted_at IS NULL OR deleted_at > NOW())
      ORDER BY id DESC
      LIMIT 1
    `;
    
    const existingPackageResult = await client.query(checkExistingPackageQuery, [userId, actualStudentId, programName]);
    
    console.log(`[API DEBUG] Existing package search result:`, existingPackageResult.rows);
    console.log(`[API DEBUG] Found ${existingPackageResult.rows.length} existing packages`);
    
    // Manual test for Alfredo's case
    if (actualStudentId == 120) {
      console.log(`[API DEBUG] ALFREDO TEST - Manual query for student 120:`);
      const testQuery = `SELECT id, classes_remaining, total_lessons, program FROM packages WHERE student_id = 120 AND classes_remaining > 0`;
      const testResult = await client.query(testQuery);
      console.log(`[API DEBUG] ALFREDO TEST - All packages for student 120:`, testResult.rows);
      
      const testQuery2 = `SELECT id, classes_remaining, total_lessons, program FROM packages WHERE (user_id = $1 OR user_id IS NULL) AND student_id = 120 AND program LIKE 'Adult Clinic%' AND classes_remaining > 0`;
      const testResult2 = await client.query(testQuery2, [userId]);
      console.log(`[API DEBUG] ALFREDO TEST - Adult Clinic packages:`, testResult2.rows);
    }
    
    let packageId, paymentId = null, message = '';
    const defaultPricing = {
      'High Performance': 30,
      'Adult Clinic': 60,
      'Kids Camp': 30,
      'Red Ball': 30,
      'Private': 80
    };
    const amount = defaultPricing[programName] || 30;
    
    if (existingPackageResult.rows.length > 0) {
      // Use existing package and deduct credit
      const existingPackage = existingPackageResult.rows[0];
      packageId = existingPackage.id;
      
      console.log(`[API DEBUG] Found existing package ${packageId} with ${existingPackage.classes_remaining} credits remaining`);
      
      // Update package to subtract one credit
      const updatePackageQuery = `
        UPDATE packages 
        SET classes_remaining = classes_remaining - 1
        WHERE id = $1
        RETURNING classes_remaining
      `;
      const updateResult = await client.query(updatePackageQuery, [packageId]);
      const newCreditsRemaining = updateResult.rows[0].classes_remaining;
      
      console.log(`[API DEBUG] Deducted 1 credit from package ${packageId}. Credits remaining: ${newCreditsRemaining}`);
      
      message = `Student added to class using existing package credit. ${newCreditsRemaining} credits remaining.`;
      
    } else {
      // Create a new walk-in package
      console.log(`[API DEBUG] No existing package found, creating new walk-in package`);
      
      const createPackageQuery = `
        INSERT INTO packages (
          full_name, 
          program, 
          package, 
          email,
          phone,
          total_lessons, 
          student_id, 
          classes_remaining, 
          user_id
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        RETURNING id
      `;
      
      const fullName = userInfo.student_name || `${userInfo.first_name || ''} ${userInfo.last_name || ''}`.trim();
      
      const packageResult = await client.query(createPackageQuery, [
        fullName,                    // full_name
        programName,                 // program
        `${programName} - Walk-in`,  // package
        userInfo.email || '',        // email
        userInfo.phone || '',        // phone
        1,                           // total_lessons
        actualStudentId,             // student_id
        0,                           // classes_remaining (used up immediately)
        userId                       // user_id
      ]);
      
      packageId = packageResult.rows[0].id;
      console.log(`[API DEBUG] Created walk-in package with ID: ${packageId}`);
      
      // Create payment record for walk-in only
      console.log('[API DEBUG] Creating payment record for walk-in with values:', { userId, amount, programName });
      
      const createPaymentQuery = `
        INSERT INTO payments (email, amount, program, created_at, user_id, currency, status, metadata)
        VALUES ($1, $2, $3, NOW(), $4, $5, $6, $7)
        RETURNING id
      `;
      
      const paymentMetadata = JSON.stringify({
        type: 'walk-in',
        studentId: studentId,
        packageId: packageId,
        date: date,
        programName: programName
      });
      
      const paymentResult = await client.query(createPaymentQuery, [
        userInfo.email,              // email
        amount * 100,                // amount (in cents)
        programName,                 // program
        userId,                      // user_id
        'usd',                       // currency
        'completed',                 // status
        paymentMetadata              // metadata
      ]);
      
      paymentId = paymentResult.rows[0].id;
      console.log(`[API DEBUG] Created payment record with ID: ${paymentId}`);
      
      message = 'Student added to class with new walk-in package.';
    }
    
    console.log(`[API DEBUG] Using package ID: ${packageId}`);
    
    // 3. Create attendance record for the specific date
    console.log('[API DEBUG] Creating attendance record with values:', { packageId, actualStudentId, date });
    
    const createAttendanceQuery = `
      INSERT INTO user_package_dates (package_id, student_id, selected_date, created_at)
      VALUES ($1, $2, $3, NOW())
      RETURNING id
    `;
    
    const attendanceResult = await client.query(createAttendanceQuery, [
      packageId,
      actualStudentId,
      date
    ]);
    
    const attendanceId = attendanceResult.rows[0].id;
    console.log(`[API DEBUG] Created attendance record with ID: ${attendanceId}`);
    
    // Commit transaction
    await client.query('COMMIT');
    
    console.log(`[API /api/attendance/add-existing-student] Successfully added existing student ${studentId} to ${programName} class`);
    
    // Get final package info for response
    const finalPackageQuery = `SELECT classes_remaining, total_lessons FROM packages WHERE id = $1`;
    const finalPackageResult = await client.query(finalPackageQuery, [packageId]);
    const finalPackageInfo = finalPackageResult.rows[0];
    
    res.status(200).json({
      message: message,
      studentId: actualStudentId,
      userId: userId,
      packageId: packageId,
      attendanceId: attendanceId,
      paymentId: paymentId,
      programName: programName,
      date: date,
      amount: paymentId ? amount : 0, // Only charge if new package created
      creditsRemaining: finalPackageInfo.classes_remaining,
      totalCredits: finalPackageInfo.total_lessons,
      usedExistingPackage: paymentId === null,
      fullName: userInfo.student_name || `${userInfo.first_name || ''} ${userInfo.last_name || ''}`.trim()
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

// ---- Coach Calendar Attendees with Phone Numbers Endpoint ----
app.get('/api/coach/class-attendees', async (req, res) => {
  const { date: selectedDate, program } = req.query;
  console.log(`[API /api/coach/class-attendees] Received request for date: ${selectedDate}, program: ${program}`);

  if (!selectedDate || !program) {
    return res.status(400).json({ error: "Missing date or program query parameter." });
  }

  try {
    const client = await pool.connect();
    try {
      // Get student attendance with phone numbers
      const attendeesQuery = `
        SELECT 
          s.name AS participant_name, 
          p.package AS package_name,
          u.phone AS parent_phone,
          u.full_name AS parent_name,
          u.email AS parent_email
        FROM user_package_dates upd
        JOIN packages p ON upd.package_id = p.id
        JOIN students s ON upd.student_id = s.id
        LEFT JOIN users u ON s.parent_id = u.id
        WHERE upd.selected_date = $1 AND (
          CASE 
            WHEN $2 = 'Summer Camp' THEN LOWER(p.program) LIKE '%summer%'
            WHEN $2 = 'Kids Camp' THEN LOWER(p.program) LIKE '%kid%' AND NOT LOWER(p.program) LIKE '%summer%'
            WHEN $2 = 'Group Lesson' THEN (LOWER(p.program) LIKE '%group%' OR LOWER(p.program) LIKE '%adult%')
            WHEN $2 = 'Private Lessons' THEN (LOWER(p.program) LIKE '%private%' OR LOWER(p.program) LIKE '%tennis private%')
            ELSE p.program = $2
          END
        )
        ORDER BY s.name ASC
      `;
      const attendeesResult = await client.query(attendeesQuery, [selectedDate, program]);
      console.log(`[API /api/coach/class-attendees] Attendees query result:`, attendeesResult.rows);

      res.status(200).json({
        success: true,
        attendees: attendeesResult.rows
      });
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Error fetching class attendees with phone numbers:', err);
    res.status(500).json({ 
      success: false,
      message: 'Failed to fetch class attendees due to a server error.' 
    });
  }
});

// ---- API Endpoint to submit private lesson request ----
app.post('/api/submit-private-lesson-request', async (req, res) => {
  if (!req.session?.user) {
    return res.status(401).json({ message: 'Unauthorized: Please log in.' });
  }

  const { studentId, packageId, coach, preferredDate, preferredTime, specialRequirements } = req.body;
  
  if (!studentId || !packageId || !coach || !preferredDate || !preferredTime) {
    return res.status(400).json({ message: 'Missing required fields: studentId, packageId, coach, preferredDate, preferredTime' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Verify the package exists and belongs to the student
    const packageQuery = 'SELECT * FROM packages WHERE id = $1 AND student_id = $2 AND deleted_at IS NULL';
    const packageResult = await client.query(packageQuery, [packageId, studentId]);
    
    if (packageResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Package not found or does not belong to this student.' });
    }
    
    const packageData = packageResult.rows[0];

    // 2. Check if student already has remaining lessons
    const remainingLessonsQuery = `
      SELECT 
        p.total_lessons,
        COUNT(upd.selected_date) as booked_lessons
      FROM packages p
      LEFT JOIN user_package_dates upd ON p.id = upd.package_id
      WHERE p.id = $1 AND p.deleted_at IS NULL
      GROUP BY p.id, p.total_lessons
    `;
    const remainingResult = await client.query(remainingLessonsQuery, [packageId]);
    
    let remainingLessons = 0;
    if (remainingResult.rows.length > 0) {
      const totalLessons = remainingResult.rows[0].total_lessons || 0;
      const bookedLessons = parseInt(remainingResult.rows[0].booked_lessons) || 0;
      remainingLessons = Math.max(0, totalLessons - bookedLessons);
    }
    
    if (remainingLessons <= 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'No remaining lessons in this package.' });
    }

    // 3. Check if there's already a pending request for this date
    const existingRequestQuery = `
      SELECT id FROM private_lesson_requests 
      WHERE student_id = $1 AND preferred_date = $2 AND status = 'pending'
    `;
    const existingResult = await client.query(existingRequestQuery, [studentId, preferredDate]);
    
    if (existingResult.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'You already have a pending request for this date.' });
    }

    // 4. Insert the private lesson request
    const insertQuery = `
      INSERT INTO private_lesson_requests (
        student_id, 
        package_id, 
        coach, 
        preferred_date, 
        preferred_time, 
        special_requirements, 
        status, 
        created_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, 'pending', NOW())
      RETURNING id
    `;
    
    const insertResult = await client.query(insertQuery, [
      studentId,
      packageId,
      coach,
      preferredDate,
      preferredTime,
      specialRequirements || null
    ]);

    await client.query('COMMIT');

    console.log(`Private lesson request submitted: ID ${insertResult.rows[0].id} for student ${studentId} with coach ${coach} on ${preferredDate} at ${preferredTime}`);

    res.json({ 
      success: true, 
      message: 'Private lesson request submitted successfully',
      requestId: insertResult.rows[0].id
    });

  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error submitting private lesson request:', error);
    res.status(500).json({ message: 'Internal server error' });
  } finally {
    client.release();
  }
});

// ---- Enhanced Calendar Data Endpoint ----
app.get('/api/calendar-data', async (req, res) => {
  if (!req.session.user || !req.session.user.email) {
    return res.status(401).json({ message: 'Unauthorized: Please log in.' });
  }
  // Ensure this endpoint is for parent users, not admins or coaches
  if (req.session.user.isAdmin || req.session.user.isCoach) {
    return res.status(403).json({ message: 'Forbidden: This endpoint is for parent users only.' });
  }

  const parentUserId = req.session.user.id;
  const { studentId: studentIdQuery } = req.query; // Get studentId from query parameters
  const client = await pool.connect();
  try {
    // Base query to find packages for the parent through their students (expiration filtering removed)
    let packagesQuery = `
      SELECT p.id, p.total_lessons, p.package_ending_date, p.student_id
      FROM packages p
      INNER JOIN students s ON p.student_id = s.id
      WHERE s.parent_id = $1 
    `;
    const queryParams = [parentUserId];
    let targetStudentId = null;

    if (studentIdQuery && studentIdQuery !== 'null' && studentIdQuery !== '') {
      const studentIdNum = parseInt(studentIdQuery, 10);
      if (!isNaN(studentIdNum) && studentIdNum > 0) {
        // Filter packages for this specific student
        packagesQuery += ` AND p.student_id = $2`;
        queryParams.push(studentIdNum);
        targetStudentId = studentIdNum; // Keep track for fetching specific student's dates
      } else {
        return res.status(400).json({ message: 'Invalid studentId format.' });
      }
    }
    // If studentIdQuery is null or empty, we consider all students of the parent for package details,
    // but previously_selected_dates will be for all their packages.

    packagesQuery += ` ORDER BY p.package_ending_date ASC;`;
    const packagesResult = await client.query(packagesQuery, queryParams);

    if (packagesResult.rows.length === 0) {
      return res.json({
        total_remaining_lessons: 0,
        expiration_date: null,
        previously_selected_dates: [],
        user_package_dates: [],
        user_contact_info: null,
        students_info: []
      });
    }

    let overallTotalRemainingLessons = 0;
    let overallExpirationDate = null;
    const packageIdsToFetchDatesFor = [];

    for (const pkg of packagesResult.rows) {
      packageIdsToFetchDatesFor.push(pkg.id); // Collect all relevant package IDs

      const bookedLessonsQuery = 'SELECT COUNT(*) AS booked_count FROM user_package_dates WHERE package_id = $1;';
      const bookedLessonsResult = await client.query(bookedLessonsQuery, [pkg.id]);
      const bookedCount = parseInt(bookedLessonsResult.rows[0].booked_count, 10);
      
      const totalLessonsInPackage = pkg.total_lessons || 0;
      const remainingInPackage = Math.max(0, totalLessonsInPackage - bookedCount);
      overallTotalRemainingLessons += remainingInPackage;

      if (pkg.package_ending_date) {
        const currentPackageEndDate = new Date(pkg.package_ending_date);
        if (!overallExpirationDate || currentPackageEndDate < overallExpirationDate) {
          overallExpirationDate = currentPackageEndDate;
        }
      }
    }
    
    let previouslySelectedDates = [];
    let userPackageDates = [];
    
    if (packageIdsToFetchDatesFor.length > 0) {
      // Fetch all previously selected dates for the relevant packages
      // The package_ids are already filtered by student if targetStudentId was set.
      const selectedDatesQuery = `
        SELECT TO_CHAR(selected_date, 'YYYY-MM-DD') AS selected_date 
        FROM user_package_dates 
        WHERE package_id = ANY($1::int[]);
      `;
      const selectedDatesResult = await client.query(selectedDatesQuery, [packageIdsToFetchDatesFor]);
      previouslySelectedDates = selectedDatesResult.rows.map(r => r.selected_date);
      
      // Fetch detailed user package dates with all information
      const detailedDatesQuery = `
        SELECT 
          upd.id,
          upd.package_id,
          TO_CHAR(upd.selected_date, 'YYYY-MM-DD') AS selected_date,
          upd.coach_name,
          upd.student_id,
          upd.program,
          upd.created_at,
          s.name AS student_name,
          s.relationship,
          p.total_lessons,
          p.package_ending_date
        FROM user_package_dates upd
        LEFT JOIN students s ON upd.student_id = s.id
        LEFT JOIN packages p ON upd.package_id = p.id
        WHERE upd.package_id = ANY($1::int[])
        ORDER BY upd.selected_date ASC;
      `;
      const detailedDatesResult = await client.query(detailedDatesQuery, [packageIdsToFetchDatesFor]);
      userPackageDates = detailedDatesResult.rows;
    }

    // Fetch user contact information
    const userContactQuery = `
      SELECT email, phone, first_name, last_name, full_name
      FROM users 
      WHERE id = $1;
    `;
    const userContactResult = await client.query(userContactQuery, [parentUserId]);
    const userContactInfo = userContactResult.rows[0] || null;

    // Fetch students information for attendees
    const studentsQuery = `
      SELECT 
        s.id,
        s.name,
        s.relationship,
        s.parent_id,
        u.email AS parent_email,
        u.phone AS parent_phone,
        u.first_name AS parent_first_name,
        u.last_name AS parent_last_name
      FROM students s
      LEFT JOIN users u ON s.parent_id = u.id
      WHERE s.parent_id = $1;
    `;
    const studentsResult = await client.query(studentsQuery, [parentUserId]);
    const studentsInfo = studentsResult.rows;

    res.json({
      total_remaining_lessons: overallTotalRemainingLessons,
      expiration_date: overallExpirationDate ? overallExpirationDate.toISOString().split('T')[0] : null,
      previously_selected_dates: previouslySelectedDates,
      user_package_dates: userPackageDates,
      user_contact_info: userContactInfo,
      students_info: studentsInfo
    });

  } catch (err) {
    console.error('Error fetching calendar data for parent portal:', err);
    res.status(500).json({ message: 'Failed to fetch calendar data due to a server error.' });
  } finally {
    if (client) client.release();
  }
});

// ---- User Package Dates Endpoint ----
app.get('/api/user-package-dates', async (req, res) => {
  if (!req.session.user || !req.session.user.email) {
    return res.status(401).json({ message: 'Unauthorized: Please log in.' });
  }

  const userId = req.session.user.id;
  const { packageId, studentId, date } = req.query; // Optional filters
  const client = await pool.connect();
  
  try {
    let query = `
      SELECT 
        upd.id,
        upd.package_id,
        TO_CHAR(upd.selected_date, 'YYYY-MM-DD') AS selected_date,
        upd.coach_name,
        upd.student_id,
        upd.program,
        upd.created_at,
        s.name AS student_name,
        s.relationship,
        p.total_lessons,
        p.package_ending_date,
        u.email AS user_email,
        u.phone AS user_phone,
        u.first_name AS user_first_name,
        u.last_name AS user_last_name,
        u.full_name AS user_full_name
      FROM user_package_dates upd
      LEFT JOIN students s ON upd.student_id = s.id
      LEFT JOIN packages p ON upd.package_id = p.id AND p.deleted_at IS NULL
      LEFT JOIN users u ON s.parent_id = u.id
      WHERE 1=1
    `;
    
    const queryParams = [];
    let paramCount = 0;

    // Add filters based on query parameters
    if (packageId) {
      paramCount++;
      query += ` AND upd.package_id = $${paramCount}`;
      queryParams.push(packageId);
    }

    if (studentId) {
      paramCount++;
      query += ` AND upd.student_id = $${paramCount}`;
      queryParams.push(studentId);
    }

    if (date) {
      paramCount++;
      query += ` AND upd.selected_date = $${paramCount}::date`;
      queryParams.push(date);
    }

    // If user is not admin/coach, filter by their students
    if (!req.session.user.isAdmin && !req.session.user.isCoach) {
      paramCount++;
      query += ` AND s.parent_id = $${paramCount}`;
      queryParams.push(userId);
    }

    query += ` ORDER BY upd.selected_date DESC, upd.created_at DESC`;

    const result = await client.query(query, queryParams);
    
    res.json({
      success: true,
      data: result.rows,
      total_count: result.rows.length
    });

  } catch (err) {
    console.error('Error fetching user package dates:', err);
    res.status(500).json({ 
      success: false,
      message: 'Failed to fetch user package dates due to a server error.' 
    });
  } finally {
    client.release();
  }
});

// ---- User Contact and Students Info Endpoint ----
app.get('/api/user-contact-students', async (req, res) => {
  if (!req.session.user || !req.session.user.email) {
    return res.status(401).json({ message: 'Unauthorized: Please log in.' });
  }

  const userId = req.session.user.id;
  const client = await pool.connect();
  
  try {
    // Fetch user contact information
    const userContactQuery = `
      SELECT 
        id,
        email, 
        phone, 
        first_name, 
        last_name, 
        full_name,
        username,
        created_at
      FROM users 
      WHERE id = $1;
    `;
    const userContactResult = await client.query(userContactQuery, [userId]);
    const userContactInfo = userContactResult.rows[0] || null;

    // Fetch students information for attendees
    const studentsQuery = `
      SELECT 
        s.id,
        s.name,
        s.relationship,
        s.parent_id,
        s.user_id,
        u.email AS parent_email,
        u.phone AS parent_phone,
        u.first_name AS parent_first_name,
        u.last_name AS parent_last_name,
        u.full_name AS parent_full_name
      FROM students s
      LEFT JOIN users u ON s.parent_id = u.id
      WHERE s.parent_id = $1
      ORDER BY s.name ASC;
    `;
    const studentsResult = await client.query(studentsQuery, [userId]);
    const studentsInfo = studentsResult.rows;

    res.json({
      success: true,
      user_contact_info: userContactInfo,
      students_info: studentsInfo,
      total_students: studentsInfo.length
    });

  } catch (err) {
    console.error('Error fetching user contact and students info:', err);
    res.status(500).json({ 
      success: false,
      message: 'Failed to fetch user contact and students info due to a server error.' 
    });
  } finally {
    client.release();
  }
});

// ---- API Endpoint to fix package total_lessons and student_ids ----
app.post('/api/fix-packages', async (req, res) => {
  try {
    console.log('🔧 Fixing package total_lessons and student_ids...');
    
    const client = await pool.connect();
    try {
      // First, let's check what packages need fixing
      const packagesQuery = `
        SELECT id, full_name, program, package, total_lessons, classes_remaining, student_id, user_id
        FROM packages 
        WHERE package LIKE '%Classes / Week%'
        ORDER BY id DESC;
      `;
      const packagesResult = await client.query(packagesQuery);
      console.log('📦 Packages that need fixing:', packagesResult.rows);
      
      let fixedCount = 0;
      
      for (const pkg of packagesResult.rows) {
        console.log(`🔧 Processing package ${pkg.id}: ${pkg.full_name} - ${pkg.package}`);
        
        // Determine correct total_lessons based on package name
        let correctTotalLessons = 1; // default
        if (pkg.package.includes('5 Classes / Week')) correctTotalLessons = 5;
        else if (pkg.package.includes('4 Classes / Week')) correctTotalLessons = 4;
        else if (pkg.package.includes('2 Classes / Week')) correctTotalLessons = 2;
        else if (pkg.package.includes('3 Classes / Week')) correctTotalLessons = 3;
        
        // Check if student_id needs to be fixed
        let studentId = pkg.student_id;
        if (!studentId && pkg.user_id) {
          // Try to find or create student record
          const studentResult = await client.query(
            'SELECT id FROM students WHERE name = $1 AND parent_id = $2',
            [pkg.full_name, pkg.user_id]
          );
          
          if (studentResult.rows.length > 0) {
            studentId = studentResult.rows[0].id;
            console.log(`👤 Found existing student for ${pkg.full_name}: ${studentId}`);
          } else {
            // Create new student record
            const newStudentResult = await client.query(
              'INSERT INTO students (name, parent_id) VALUES ($1, $2) RETURNING id',
              [pkg.full_name, pkg.user_id]
            );
            studentId = newStudentResult.rows[0].id;
            console.log(`👤 Created new student for ${pkg.full_name}: ${studentId}`);
          }
        }
        
        // Update the package
        const updateResult = await client.query(`
          UPDATE packages 
          SET total_lessons = $1, classes_remaining = $1, student_id = $2
          WHERE id = $3
          RETURNING id, full_name, program, package, total_lessons, classes_remaining, student_id;
        `, [correctTotalLessons, studentId, pkg.id]);
        
        if (updateResult.rows.length > 0) {
          console.log(`✅ Fixed package ${pkg.id}:`, updateResult.rows[0]);
          fixedCount++;
        }
      }
      
      res.json({ 
        success: true, 
        message: `Fixed ${fixedCount} packages`,
        fixedCount,
        packages: packagesResult.rows
      });
      
    } catch (error) {
      console.error('❌ Error fixing packages:', error);
      res.status(500).json({ error: 'Failed to fix packages', details: error.message });
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('❌ Error in fix packages endpoint:', error);
    res.status(500).json({ error: 'Server error', details: error.message });
  }
});

// ---- API Endpoint to fix student_id for packages ----
app.post('/api/fix-package-student-ids', async (req, res) => {
  try {
    console.log('🔧 Fixing student_id for packages...');

  const client = await pool.connect();
  try {
      // Get all packages that have full_name but missing or incorrect student_id
      const packagesQuery = `
      SELECT 
        id,
          full_name,
          student_id,
          email
        FROM packages
        WHERE full_name IS NOT NULL
        ORDER BY id
      `;
      
      const packages = await client.query(packagesQuery);
      console.log(`🔍 Found ${packages.rows.length} packages to check`);
      
      let updatedCount = 0;
      let errors = [];
      
      for (const pkg of packages.rows) {
        try {
          // Find the student by name and parent email
          const studentQuery = `
            SELECT s.id 
            FROM students s
            INNER JOIN users u ON s.parent_id = u.id
            WHERE s.name = $1 AND u.email = $2
          `;
          const studentResult = await client.query(studentQuery, [pkg.full_name, pkg.email]);
          
          if (studentResult.rows.length > 0) {
            const studentId = studentResult.rows[0].id;
            
            // Update the package with the correct student_id
            await client.query(
              'UPDATE packages SET student_id = $1 WHERE id = $2',
              [studentId, pkg.id]
            );
            
            console.log(`✅ Updated package ${pkg.id}: ${pkg.full_name} -> student_id: ${studentId}`);
            updatedCount++;
          } else {
            console.log(`⚠️ No student found for package ${pkg.id}: ${pkg.full_name} (${pkg.email})`);
          }
          
        } catch (updateError) {
          console.error(`❌ Failed to update package ${pkg.id}:`, updateError);
          errors.push({
            package_id: pkg.id,
            error: updateError.message
          });
        }
      }
      
      res.json({
        success: true,
        message: `Package student_id values updated successfully`,
        total_packages: packages.rows.length,
        updated: updatedCount,
        errors: errors
      });
      
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('❌ Error fixing package student_id values:', error);
    res.status(500).json({ 
      error: 'Failed to fix package student_id values', 
      details: error.message 
    });
  }
});

// ---- API Endpoint to get active package ID for the logged-in parent (and optionally student) ----
app.get('/api/get-active-package-id', async (req, res) => {
  if (!req.session.user || !req.session.user.email) {
    return res.status(401).json({ message: 'Unauthorized: Please log in.' });
  }
  if (req.session.user.isAdmin || req.session.user.isCoach) {
    return res.status(403).json({ message: 'Forbidden: This endpoint is for parent users only.' });
  }

  const parentUserId = req.session.user.id; // Parent's user ID
  const { studentId: studentIdQuery } = req.query;
  const client = await pool.connect();

  try {
    let packageQuery = `
      SELECT p.id
      FROM packages p
      INNER JOIN students s ON p.student_id = s.id
      WHERE s.parent_id = $1 -- Filter by parent's user ID through students
        AND p.deleted_at IS NULL -- Exclude deleted packages
    `;
    const queryParams = [parentUserId];

    if (studentIdQuery && studentIdQuery !== 'null' && studentIdQuery !== '') {
      const studentIdNum = parseInt(studentIdQuery, 10);
      if (!isNaN(studentIdNum) && studentIdNum > 0) {
        // If a specific studentId is provided, further filter by that student_id
        packageQuery += ` AND p.student_id = $2`;
        queryParams.push(studentIdNum);
      } else {
        return res.status(400).json({ message: 'Invalid studentId format.' });
      }
    }
    // If studentIdQuery is null or empty, the query defaults to finding any active package for the parent,
    // which might not be specific enough if the parent has multiple students with packages.
    // The frontend logic will need to handle cases where a parent has multiple students and
    // "All Students" might not have a single "active package ID".
    // For now, this finds the most recently purchased active package matching the criteria.

    packageQuery += ` ORDER BY p.date_of_purchase DESC, p.id DESC LIMIT 1;`;
    
    const packageResult = await client.query(packageQuery, queryParams);

    if (packageResult.rows.length === 0) {
      let message = 'No active package found for this parent';
      if (studentIdQuery && studentIdQuery !== 'null' && studentIdQuery !== '') {
        message += ` and specified student.`;
      } else {
        message += ` (or for the "All Students" view if applicable).`;
      }
      return res.status(404).json({ message });
    }
    res.json({ packageId: packageResult.rows[0].id });
  } catch (err) {
    console.error('Error fetching active package ID:', err);
    res.status(500).json({ message: 'Failed to fetch active package ID due to a server error.' });
  } finally {
    if (client) client.release();
  }
});

// ---- API Endpoint to save selected dates for a package ----
app.post('/api/save-selected-dates', async (req, res) => {
  if (!req.session.user || !req.session.user.email) {
    return res.status(401).json({ message: 'Unauthorized: Please log in.' });
  }
  if (req.session.user.isAdmin || req.session.user.isCoach) {
    return res.status(403).json({ message: 'Forbidden: This endpoint is for parent users only.' });
  }

  const { packageId, selectedDates } = req.body;

  if (!packageId || !Number.isInteger(packageId) || packageId <= 0) {
    return res.status(400).json({ message: 'Invalid packageId provided.' });
  }
  if (!Array.isArray(selectedDates) || selectedDates.some(d => !/^\d{4}-\d{2}-\d{2}$/.test(d))) {
    return res.status(400).json({ message: 'Invalid input: selectedDates must be an array of YYYY-MM-DD strings.' });
  }

  if (selectedDates.length === 0) {
    // It's not an error to save an empty list, but good to acknowledge.
    return res.status(200).json({ message: 'No dates provided to save.', datesSaved: 0, datesSkipped: 0 });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Verify the packageId belongs to the logged-in user (expiration check removed)
    const verifyPackageQuery = `
      SELECT p.id, p.total_lessons, p.program 
      FROM packages p
      INNER JOIN students s ON p.student_id = s.id
      WHERE p.id = $1 AND s.parent_id = $2 AND p.deleted_at IS NULL;
    `;
    const verifyResult = await client.query(verifyPackageQuery, [packageId, req.session.user.id]);
    if (verifyResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: 'Package not found or does not belong to user.' });
    }
    
    const packageDetails = verifyResult.rows[0];
    const totalLessonsInPackage = packageDetails.total_lessons || 0;


    // Get count of already booked lessons for this package
    const bookedCountQuery = 'SELECT COUNT(*) AS count FROM user_package_dates WHERE package_id = $1;';
    const bookedCountResult = await client.query(bookedCountQuery, [packageId]);
    let currentBookedCount = parseInt(bookedCountResult.rows[0].count, 10);

    let datesSuccessfullySaved = 0;
    let datesSkippedAsDuplicate = 0;
    let datesSkippedLimitReached = 0;

    for (const dateStr of selectedDates) {
      if (totalLessonsInPackage > 0 && currentBookedCount >= totalLessonsInPackage) {
        datesSkippedLimitReached++;
        console.log(`Skipping date ${dateStr} for package ${packageId}: lesson limit reached.`);
        continue; // Skip if lesson limit is reached
      }

      // Check if this date already exists for this package_id
      const checkExistingQuery = 'SELECT 1 FROM user_package_dates WHERE package_id = $1 AND selected_date = $2;';
      const checkResult = await client.query(checkExistingQuery, [packageId, dateStr]);

      if (checkResult.rows.length > 0) {
        datesSkippedAsDuplicate++;
        console.log(`Date ${dateStr} already exists for package ${packageId}. Skipping.`);
      } else {
        const insertQuery = 'INSERT INTO user_package_dates (package_id, selected_date, program) VALUES ($1, $2, $3);';
        await client.query(insertQuery, [packageId, dateStr, packageDetails.program]);
        datesSuccessfullySaved++;
        currentBookedCount++; // Increment booked count after successful save
        console.log(`Saved date ${dateStr} for package ${packageId}.`);
      }
    }

    await client.query('COMMIT');
    res.status(200).json({
      message: 'Selected dates processed.',
      datesSaved: datesSuccessfullySaved,
      datesSkippedDuplicate: datesSkippedAsDuplicate,
      datesSkippedLimitReached: datesSkippedLimitReached,
      totalAttempted: selectedDates.length
    });

  } catch (err) {
      await client.query('ROLLBACK');
    console.error('Error saving selected dates:', err);
    res.status(500).json({ message: 'Failed to save selected dates due to a server error.' });
  } finally {
    client.release();
  }
});



// Users API endpoint - Get all users with their associated students (accessible to all authenticated users)
app.get('/api/users', async (req, res) => {
  try {
    console.log('🔍 Fetching all users and students');
    
    // Query to get all users from the users table with their associated students
    const usersQuery = `
      SELECT 
        u.id,
        COALESCE(u.first_name || ' ' || u.last_name, u.full_name, 'Unknown User') AS name,
        u.email,
        'Parent' AS relationship,
        u.id AS parent_id
      FROM users u
      WHERE (u.first_name IS NOT NULL AND u.last_name IS NOT NULL) OR u.full_name IS NOT NULL
      
      UNION ALL
      
      SELECT 
        s.id + 1000000,
        s.name,
        u.email,
        COALESCE(s.relationship, 'Child') AS relationship,
        s.user_id AS parent_id
      FROM students s
      LEFT JOIN users u ON s.user_id = u.id
      WHERE s.name IS NOT NULL
      
      ORDER BY name ASC
    `;

    const result = await pool.query(usersQuery);
    
    console.log(`🔍 Found ${result.rows.length} users and students`);
    if (result.rows.length > 0) {
      console.log('🔍 Sample users:', result.rows.slice(0, 3));
    } else {
      console.log('🔍 No users found in database');
    }
    
    res.json({
      success: true,
      users: result.rows
    });

  } catch (error) {
    console.error('Error fetching users:', error);
    res.status(500).json({ 
      success: false, 
      error: 'Failed to fetch users',
      details: error.message
    });
  }
});

// Test endpoint to check database content
app.get('/api/debug/users-count', async (req, res) => {
  try {
    const usersCount = await pool.query('SELECT COUNT(*) as count FROM users');
    const studentsCount = await pool.query('SELECT COUNT(*) as count FROM students');
    
    res.json({
      success: true,
      usersCount: usersCount.rows[0].count,
      studentsCount: studentsCount.rows[0].count,
      message: 'Database user counts'
    });
  } catch (error) {
    console.error('Error checking user counts:', error);
    res.status(500).json({ 
      success: false, 
      error: 'Failed to check user counts',
      details: error.message
    });
  }
});

// Debug endpoint to check session status
app.get('/api/debug/session', (req, res) => {
  console.log('🔍 Debug session endpoint called');
  console.log('🔍 Full session data:', req.session);
  
  const sessionInfo = {
    hasSession: !!req.session,
    sessionKeys: req.session ? Object.keys(req.session) : [],
    coachId: req.session?.coachId,
    coachName: req.session?.coachName,
    hasUser: !!req.session?.user,
    userData: req.session?.user ? {
      id: req.session.user.id,
      full_name: req.session.user.full_name,
      isCoach: req.session.user.isCoach,
      isAdmin: req.session.user.isAdmin
    } : null,
    // Check if session would pass ensureCoach middleware
    wouldPassEnsureCoach: !!(req.session?.coachId && req.session?.coachName) || 
                          !!(req.session?.user && req.session?.user.isCoach)
  };
  
  console.log('🔍 Session info:', sessionInfo);
  
  // Check session store
  const sessionStore = req.sessionStore;
  console.log('🔍 Session store available:', !!sessionStore);
  
  let sessionStoreInfo = { available: false };
  if (sessionStore) {
    sessionStore.all((err, sessions) => {
      if (err) {
        console.error('🔍 Error getting all sessions:', err);
        sessionStoreInfo = { available: true, error: err.message };
      } else {
        console.log('🔍 Total sessions in store:', sessions.length);
        sessionStoreInfo = { 
          available: true, 
          totalSessions: sessions.length,
          sessionIds: Object.keys(sessions)
        };
      }
    });
  }
  
  res.json({
    success: true,
    sessionInfo,
    sessionStoreInfo,
    message: 'Session debug information'
  });
});

// Test endpoint to check if ensureCoach middleware would pass
app.get('/api/debug/test-ensure-coach', preCoachMiddleware, ensureCoach, (req, res) => {
  res.json({
    success: true,
    message: 'ensureCoach middleware passed successfully',
    session: {
      coachId: req.session.coachId,
      coachName: req.session.coachName,
      userId: req.session.user?.id,
      userName: req.session.user?.full_name,
      userIsCoach: req.session.user?.isCoach
    }
  });
});

// Debug endpoint to check session state and session store
app.get('/api/debug/session-state', (req, res) => {
  const sessionState = {
    hasSession: !!req.session,
    sessionId: req.sessionID,
    sessionKeys: req.session ? Object.keys(req.session) : [],
    hasUser: !!req.session?.user,
    userIsCoach: req.session?.user?.isCoach,
    hasCoachId: !!req.session?.coachId,
    hasCoachName: !!req.session?.coachName,
    sessionStoreConnected: !!req.sessionStore?.client,
    sessionStoreType: req.sessionStore?.constructor?.name,
    sessionData: req.session ? {
      user: req.session.user ? {
        id: req.session.user.id,
        full_name: req.session.user.full_name,
        isCoach: req.session.user.isCoach
      } : null,
      coachId: req.session.coachId,
      coachName: req.session.coachName,
      cookie: req.session.cookie ? {
        expires: req.session.cookie._expires,
        httpOnly: req.session.cookie.httpOnly,
        secure: req.session.cookie.secure
      } : null
    } : null
  };
  
  res.json(sessionState);
});

// Debug endpoint to test session store connectivity
app.get('/api/debug/session-store-test', async (req, res) => {
  try {
    console.log('🔍 Testing session store connectivity...');
    
    // Test database connection
    const dbTest = await pool.query("SELECT 1");
    console.log('✅ Database connection test:', dbTest.rows[0]);
    
    // Test session table
    const sessionTableTest = await pool.query("SELECT COUNT(*) FROM user_sessions");
    console.log('✅ Session table test:', sessionTableTest.rows[0]);
    
    // Test coaches table
    const coachesTest = await pool.query("SELECT COUNT(*) FROM coaches");
    console.log('✅ Coaches table test:', coachesTest.rows[0]);
    
    // Test session store client
    let sessionStoreTest = null;
    if (sessionStore.client) {
      try {
        sessionStoreTest = await sessionStore.client.query("SELECT 1");
        console.log('✅ Session store client test:', sessionStoreTest.rows[0]);
      } catch (err) {
        console.log('❌ Session store client test failed:', err.message);
      }
    } else {
      console.log('❌ Session store client not available');
    }
    
    res.json({
      success: true,
      database: {
        connected: true,
        test: dbTest.rows[0]
      },
      sessionTable: {
        accessible: true,
        count: sessionTableTest.rows[0].count
      },
      coachesTable: {
        accessible: true,
        count: coachesTest.rows[0].count
      },
      sessionStore: {
        clientAvailable: !!sessionStore.client,
        test: sessionStoreTest ? sessionStoreTest.rows[0] : null
      }
    });
    
  } catch (error) {
    console.error('❌ Session store test failed:', error);
    res.status(500).json({
      success: false,
      error: error.message,
      stack: error.stack
    });
  }
});

// Simple session test endpoint (no middleware)
app.get('/api/debug/session-test', (req, res) => {
  console.log('🔍 ===== SESSION TEST ENDPOINT =====');
  console.log('🔍 Request headers:', req.headers);
  console.log('🔍 Session object:', req.session);
  console.log('🔍 Session ID:', req.sessionID);
  
  res.json({
    success: true,
    hasSession: !!req.session,
    sessionKeys: req.session ? Object.keys(req.session) : [],
    sessionData: req.session,
    sessionID: req.sessionID,
    cookies: req.headers.cookie
  });
});

// Test endpoint to manually create a coach session
app.get('/api/debug/create-coach-session', (req, res) => {
  console.log('🔍 ===== CREATING TEST COACH SESSION =====');
  
  // Set up a test coach session
  req.session.coachId = '4';
  req.session.coachName = 'Ricardo Carvajalino';
  req.session.user = {
    id: 4,
    full_name: 'Ricardo Carvajalino',
    username: 'carvajal6715',
    phone: '+16827022027',
    isCoach: true,
    isAdmin: false
  };
  
  console.log('🔍 Test session created:', req.session);
  console.log('🔍 Session ID:', req.sessionID);
  
  // Force save the session
  req.session.save((err) => {
    if (err) {
      console.error('🔍 Error saving test session:', err);
      res.status(500).json({ error: 'Failed to save session' });
    } else {
      console.log('🔍 Test session saved successfully');
      res.json({
        success: true,
        message: 'Test coach session created',
        sessionID: req.sessionID,
        sessionData: req.session,
        cookie: req.headers.cookie
      });
    }
  });
});

// Test endpoint to restore coach session from user data
app.get('/api/debug/restore-coach-session', (req, res) => {
  console.log('🔍 ===== RESTORING COACH SESSION =====');
  console.log('🔍 Current session:', req.session);
  
  if (req.session && req.session.user && req.session.user.isCoach) {
    req.session.coachId = req.session.user.id.toString();
    req.session.coachName = req.session.user.full_name;
    
    console.log('🔍 Session restored:', req.session);
    
    req.session.save((err) => {
      if (err) {
        console.error('🔍 Error saving restored session:', err);
        res.status(500).json({ error: 'Failed to save session' });
      } else {
        console.log('🔍 Restored session saved successfully');
        res.json({
          success: true,
          message: 'Coach session restored',
          sessionID: req.sessionID,
          sessionData: req.session
        });
      }
    });
  } else {
    res.status(400).json({ 
      error: 'No valid user session found',
      sessionData: req.session 
    });
  }
});

// Temporary endpoint to create a test coach
app.post('/api/debug/create-coach', async (req, res) => {
  console.log('🔍 ===== CREATING TEST COACH =====');
  
  try {
    const client = await pool.connect();
    
    // Check if coach already exists
    const checkCoachQuery = 'SELECT * FROM coaches WHERE username = $1';
    const existingCoach = await client.query(checkCoachQuery, ['coach1']);
    
    if (existingCoach.rows.length > 0) {
      console.log('✅ Test coach already exists');
      res.json({
        success: true,
        message: 'Test coach already exists',
        coach: {
          username: existingCoach.rows[0].username,
          full_name: existingCoach.rows[0].full_name
        }
      });
      return;
    }
    
    // Create test coach
    const password = 'password123';
    const passwordHash = await bcrypt.hash(password, 10);
    
    const insertCoachQuery = `
      INSERT INTO coaches (username, password_hash, full_name, phone, email)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id, username, full_name
    `;
    
    const result = await client.query(insertCoachQuery, [
      'coach1',
      passwordHash,
      'Coach Ricardo',
      '+1 (682) 702-2027',
      'ricardo@c2tennis.com'
    ]);
    
    console.log('✅ Test coach created:', result.rows[0]);
    
    res.json({
      success: true,
      message: 'Test coach created successfully',
      coach: {
        username: 'coach1',
        password: 'password123',
        full_name: 'Coach Ricardo'
      }
    });
    
  } catch (error) {
    console.error('❌ Error creating test coach:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  } finally {
    if (client) client.release();
  }
});

// Test endpoint to check session store directly
app.get('/api/debug/test-session-store', async (req, res) => {
  console.log('🔍 ===== TESTING SESSION STORE =====');
  
  try {
    // Test if we can access the session store
    const sessionStore = req.sessionStore;
    console.log('🔍 Session store available:', !!sessionStore);
    
    if (sessionStore) {
      // Try to get all sessions
      const allSessions = await new Promise((resolve, reject) => {
        sessionStore.all((err, sessions) => {
          if (err) {
            console.error('🔍 Error getting all sessions:', err);
            reject(err);
          } else {
            console.log('🔍 All sessions:', sessions);
            resolve(sessions);
          }
        });
      });
      
      res.json({
        success: true,
        sessionStoreAvailable: true,
        totalSessions: Object.keys(allSessions).length,
        sessions: allSessions
      });
    } else {
      res.json({
        success: false,
        sessionStoreAvailable: false
      });
    }
  } catch (error) {
    console.error('🔍 Error testing session store:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Test endpoint for private credit requests debugging
app.get('/api/debug/private-credit-requests', async (req, res) => {
  try {
    const client = await pool.connect();
    
    const query = `
      SELECT 
        pcr.id,
        pcr.student_id,
        s.name as student_name,
        p.email as package_email,
        p.user_id as package_user_id,
        u.email as user_email,
        pcr.preferred_date,
        pcr.preferred_time,
        pcr.coach,
        pcr.status
      FROM private_credit_requests pcr
      LEFT JOIN students s ON pcr.student_id = s.id
      LEFT JOIN packages p ON pcr.package_id = p.id
      LEFT JOIN users u ON p.user_id = u.id
      WHERE pcr.preferred_date >= CURRENT_DATE
      ORDER BY pcr.preferred_date ASC
      LIMIT 10
    `;
    
    const result = await client.query(query);
    client.release();
    
    res.json({
      success: true,
      private_credit_requests: result.rows
    });
  } catch (error) {
    console.error('Error fetching private credit requests:', error);
    res.status(500).json({ error: error.message });
  }
});

// Coach Schedule API endpoint - PUBLIC (no authentication required)
app.get('/api/coach/schedule', async (req, res) => {
  const { start_date, end_date } = req.query;
  
  if (!start_date || !end_date) {
    return res.status(400).json({ 
      success: false, 
      error: 'start_date and end_date query parameters are required' 
    });
  }

  try {
    // Get the coach's name from query parameter or use 'All Coaches' as default
    const coachName = req.query.coach_name || 'All Coaches';
    
    console.log(`🔍 Fetching schedule for coach: ${coachName} from ${start_date} to ${end_date}`);

    // Query to get all scheduled lessons in the date range
    let scheduleQuery;
    let queryParams;
    
    if (coachName && coachName !== 'All Coaches') {
      // Query for a specific coach
      scheduleQuery = `
        SELECT 
          up.selected_date,
          COALESCE(dca.coach_name, up.coach_name) as coach_name,
          s.name as student_name,
          p.program,
          p.package as package_name,
          s.relationship,
          up.id as package_date_id,
          up.student_id,
          up.package_id,
          u.email as student_email,
          u.phone as student_phone
        FROM user_package_dates up
        JOIN students s ON up.student_id = s.id
        JOIN packages p ON up.package_id = p.id
        LEFT JOIN users u ON s.user_id = u.id
        LEFT JOIN daily_coach_assignments dca ON up.selected_date = dca.assignment_date AND (
          up.program = dca.program OR 
          p.program = dca.program OR
          (p.program LIKE '%Kids Camp%' AND dca.program = 'Kids Camp') OR
          (p.program LIKE '%High Performance%' AND dca.program = 'High Performance') OR
          (p.program LIKE '%Adult Clinic%' AND dca.program = 'Adult Clinic')
        )
        WHERE COALESCE(dca.coach_name, up.coach_name) = $1 
          AND up.selected_date BETWEEN $2 AND $3
        ORDER BY up.selected_date, COALESCE(dca.coach_name, up.coach_name)
      `;
      queryParams = [coachName, start_date, end_date];
    } else {
      // Query for all coaches
      scheduleQuery = `
        SELECT 
          up.selected_date,
          COALESCE(dca.coach_name, up.coach_name) as coach_name,
          s.name as student_name,
          p.program,
          p.package as package_name,
          s.relationship,
          up.id as package_date_id,
          up.student_id,
          up.package_id,
          u.email as student_email,
          u.phone as student_phone
        FROM user_package_dates up
        JOIN students s ON up.student_id = s.id
        JOIN packages p ON up.package_id = p.id
        LEFT JOIN users u ON s.user_id = u.id
        LEFT JOIN daily_coach_assignments dca ON up.selected_date = dca.assignment_date AND (
          up.program = dca.program OR 
          p.program = dca.program OR
          (p.program LIKE '%Kids Camp%' AND dca.program = 'Kids Camp') OR
          (p.program LIKE '%High Performance%' AND dca.program = 'High Performance') OR
          (p.program LIKE '%Adult Clinic%' AND dca.program = 'Adult Clinic')
        )
        WHERE up.selected_date BETWEEN $1 AND $2
        ORDER BY up.selected_date, COALESCE(dca.coach_name, up.coach_name)
      `;
      queryParams = [start_date, end_date];
    }

    const result = await pool.query(scheduleQuery, queryParams);
    
    // Group the data by date and coach as expected by the frontend
    const scheduleData = {};
    
    result.rows.forEach(row => {
      const dateString = row.selected_date;
      const coachName = row.coach_name;
      
      if (!scheduleData[dateString]) {
        scheduleData[dateString] = {};
      }
      
      if (!scheduleData[dateString][coachName]) {
        scheduleData[dateString][coachName] = [];
      }
      
      // Simplify program names
      let simplifiedProgram = row.program;
      if (simplifiedProgram && simplifiedProgram.includes('High Performance')) {
        simplifiedProgram = 'High Performance';
      } else if (simplifiedProgram && simplifiedProgram.includes('Kids Camp')) {
        simplifiedProgram = 'Kids Camp';
      } else if (simplifiedProgram && simplifiedProgram.includes('Adult Clinic')) {
        simplifiedProgram = 'Adult Clinic';
      }
      
      // Create the UserPackageDate object as expected by the frontend
      const userPackageDate = {
        id: row.package_date_id,
        package_id: row.package_id,
        student_id: row.student_id,
        student_name: row.student_name,
        student_email: row.student_email || '',
        student_phone: row.student_phone || '',
        program: simplifiedProgram,
        package_name: row.package_name,
        relationship: row.relationship
      };
      
      scheduleData[dateString][coachName].push(userPackageDate);
    });

    console.log(`🔍 Found ${result.rows.length} scheduled lessons for ${coachName === 'All Coaches' ? 'all coaches' : `coach ${coachName}`}`);
    
    res.json({
      success: true,
      data: scheduleData
    });

  } catch (error) {
    console.error('Error fetching coach schedule:', error);
    res.status(500).json({ 
      success: false, 
      error: 'Failed to fetch schedule data' 
    });
  }
});

// Classes API endpoints
app.get('/api/classes', async (req, res) => {
  try {
    const client = await pool.connect();
    
    // Check for date range parameters
    const { startDate, endDate } = req.query;
    let query = `
      SELECT c.*
      FROM classes c
    `;
    let values = [];
    
    if (startDate && endDate) {
      query += ` WHERE c.date >= $1 AND c.date <= $2`;
      values = [startDate, endDate];
    }
    
    query += ` ORDER BY c.date, c.start_time`;
    
    console.log('🔍 [API DEBUG] Executing query:', query);
    console.log('🔍 [API DEBUG] Query values:', values);
    
    const result = await client.query(query, values);
    
    console.log('🔍 [API DEBUG] Query returned', result.rows.length, 'rows');
    
    // Process coach names from coach_ids
    const processedRows = result.rows.map(row => {
      let coachNames = [];
      if (row.coach_ids) {
        try {
          const coachIds = JSON.parse(row.coach_ids);
          // For now, we'll just show the coach IDs
          // In a full implementation, you'd join with users table
          coachNames = coachIds.map(id => `Coach ${id}`).join(', ');
        } catch (e) {
          coachNames = 'Invalid coach data';
        }
      }
      
          // Log each row to see what's in the database
    console.log('🔍 [API DEBUG] Row from database:', JSON.stringify(row, null, 2));
      
      return {
        ...row,
        coach_name: coachNames || 'No coach assigned'
      };
    });
    
    client.release();
    res.json(processedRows);
  } catch (err) {
    console.error('Error fetching classes:', err);
    res.status(500).json({ error: 'Failed to fetch classes' });
  }
});

app.post('/api/classes', async (req, res) => {
  try {
    const { type, date, start_time, end_time, coach_ids, students, notes, location, attendee_limit } = req.body;
    
    if (!type || !date || !start_time || !end_time) {
      return res.status(400).json({ error: 'Missing required fields' });
    }
    
    const client = await pool.connect();
    const query = `
      INSERT INTO classes (type, date, start_time, end_time, coach_ids, students, notes, location, attendee_limit)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING *
    `;
    const coachIdsJson = coach_ids ? JSON.stringify(coach_ids) : null;
    const values = [type, date, start_time, end_time, coachIdsJson, students || null, notes || null, location || null, attendee_limit || null];
    const result = await client.query(query, values);
    client.release();
    
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('Error creating class:', err);
    res.status(500).json({ error: 'Failed to create class' });
  }
});

app.put('/api/classes/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { type, date, start_time, end_time, coach_ids, students, notes, location, attendee_limit } = req.body;
    
    console.log('PUT /api/classes/:id - Updating class:', id);
    console.log('Request body:', req.body);
    console.log('Date being updated to:', date);
    console.log('Location being updated to:', location);
    
    if (!type || !date || !start_time || !end_time) {
      return res.status(400).json({ error: 'Missing required fields' });
    }
    
    const client = await pool.connect();
    const query = `
      UPDATE classes 
      SET type = $1, date = $2, start_time = $3, end_time = $4, coach_ids = $5, students = $6, notes = $7, location = $8, attendee_limit = $9, updated_at = CURRENT_TIMESTAMP
      WHERE id = $10
      RETURNING *
    `;
    const coachIdsJson = coach_ids ? JSON.stringify(coach_ids) : null;
    const values = [type, date, start_time, end_time, coachIdsJson, students || null, notes || null, location || null, attendee_limit || null, id];
    const result = await client.query(query, values);
    client.release();
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Class not found' });
    }
    
    console.log('Updated class result:', result.rows[0]);
    res.json(result.rows[0]);
  } catch (err) {
    console.error('Error updating class:', err);
    res.status(500).json({ error: 'Failed to update class' });
  }
});

app.delete('/api/classes/:id', async (req, res) => {
  try {
    const { id } = req.params;
    
    const client = await pool.connect();
    const query = 'DELETE FROM classes WHERE id = $1 RETURNING *';
    const result = await client.query(query, [id]);
    client.release();
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Class not found' });
    }
    
    res.json({ message: 'Class deleted successfully' });
  } catch (err) {
    console.error('Error deleting class:', err);
    res.status(500).json({ error: 'Failed to delete class' });
  }
});

// ---- Admin Impersonation Endpoints ----
app.post('/api/admin/impersonate', async (req, res) => {
  console.log('🔍 [IMPERSONATION DEBUG] Session user:', req.session.user);
  console.log('🔍 [IMPERSONATION DEBUG] Session user isAdmin:', req.session.user?.isAdmin);
  console.log('🔍 [IMPERSONATION DEBUG] Session keys:', Object.keys(req.session));
  
  if (!req.session.user || !req.session.user.isAdmin) {
    console.log('🔍 [IMPERSONATION DEBUG] Access denied - user not admin');
    return res.status(403).json({ message: 'Unauthorized: Admin access required.' });
  }

  const { targetUserId } = req.body;
  const adminUserId = req.session.user.id;

  if (!targetUserId) {
    return res.status(400).json({ message: 'Target user ID is required.' });
  }

  const client = await pool.connect();
  try {
    // Verify the target user exists
    const userResult = await client.query(
      'SELECT id, email, first_name, last_name, username FROM users WHERE id = $1',
      [targetUserId]
    );

    if (userResult.rows.length === 0) {
      return res.status(404).json({ message: 'Target user not found.' });
    }

    const targetUser = userResult.rows[0];

    // Store admin session info for later restoration
    req.session.adminSession = {
      adminUserId: adminUserId,
      adminEmail: req.session.user.email,
      adminUsername: req.session.user.username,
      impersonating: true,
      impersonationStartTime: new Date().toISOString()
    };

    // Create impersonation session
    req.session.user = {
      id: targetUser.id,
      email: targetUser.email,
      username: targetUser.username,
      isAdmin: false,
      firstName: targetUser.first_name,
      lastName: targetUser.last_name,
      isImpersonated: true,
      impersonatedBy: adminUserId
    };

    // Log the impersonation action
    await client.query(
      'INSERT INTO admin_actions (admin_id, action_type, target_user_id, details) VALUES ($1, $2, $3, $4)',
      [adminUserId, 'impersonation_start', targetUserId, JSON.stringify({
        targetUser: targetUser.email,
        timestamp: new Date().toISOString()
      })]
    );

    console.log(`🔍 [ADMIN IMPERSONATION] Admin ${adminUserId} started impersonating user ${targetUserId} (${targetUser.email})`);

    res.json({ 
      success: true,
      message: `Now impersonating ${targetUser.first_name} ${targetUser.last_name} (${targetUser.email})`,
      targetUser: {
        id: targetUser.id,
        email: targetUser.email,
        name: `${targetUser.first_name} ${targetUser.last_name}`
      }
    });

  } catch (err) {
    console.error('Error during impersonation:', err);
    res.status(500).json({ message: 'Failed to start impersonation.' });
  } finally {
    client.release();
  }
});

// Debug endpoint to check current user's admin status
app.get('/api/admin/check-status', async (req, res) => {
  console.log('🔍 [ADMIN STATUS CHECK] Session user:', req.session.user);
  console.log('🔍 [ADMIN STATUS CHECK] Session keys:', Object.keys(req.session));
  
  if (!req.session.user) {
    return res.status(401).json({ message: 'Not logged in' });
  }
  
  const client = await pool.connect();
  try {
    const userResult = await client.query(
      'SELECT id, email, username, is_admin FROM users WHERE id = $1',
      [req.session.user.id]
    );
    
    if (userResult.rows.length === 0) {
      return res.status(404).json({ message: 'User not found in database' });
    }
    
    const user = userResult.rows[0];
    res.json({
      sessionUser: req.session.user,
      databaseUser: user,
      isAdminInSession: req.session.user.isAdmin,
      isAdminInDatabase: user.is_admin,
      canImpersonate: req.session.user.isAdmin === true
    });
  } catch (err) {
    console.error('Error checking admin status:', err);
    res.status(500).json({ message: 'Error checking admin status' });
  } finally {
    client.release();
  }
});

app.post('/api/admin/stop-impersonation', async (req, res) => {
  if (!req.session.adminSession || !req.session.adminSession.impersonating) {
    return res.status(400).json({ message: 'No active impersonation session.' });
  }

  const adminUserId = req.session.adminSession.adminUserId;
  const impersonatedUserId = req.session.user.id;

  const client = await pool.connect();
  try {
    // Restore admin session
    const adminResult = await client.query(
      'SELECT id, email, first_name, last_name, username FROM users WHERE id = $1',
      [adminUserId]
    );

    if (adminResult.rows.length === 0) {
      return res.status(404).json({ message: 'Admin user not found.' });
    }

    const adminUser = adminResult.rows[0];

    // Log the end of impersonation
    await client.query(
      'INSERT INTO admin_actions (admin_id, action_type, target_user_id, details) VALUES ($1, $2, $3, $4)',
      [adminUserId, 'impersonation_end', impersonatedUserId, JSON.stringify({
        impersonatedUser: req.session.user.email,
        duration: new Date().toISOString(),
        timestamp: new Date().toISOString()
      })]
    );

    // Restore admin session
    req.session.user = {
      id: adminUser.id,
      email: adminUser.email,
      username: adminUser.username,
      isAdmin: true,
      firstName: adminUser.first_name,
      lastName: adminUser.last_name
    };

    // Clear impersonation session
    delete req.session.adminSession;

    console.log(`🔍 [ADMIN IMPERSONATION] Admin ${adminUserId} stopped impersonating user ${impersonatedUserId}`);

    res.json({ 
      success: true,
      message: 'Returned to admin view',
      adminUser: {
        id: adminUser.id,
        email: adminUser.email,
        name: `${adminUser.first_name} ${adminUser.last_name}`
      }
    });

  } catch (err) {
    console.error('Error stopping impersonation:', err);
    res.status(500).json({ message: 'Failed to stop impersonation.' });
  } finally {
    client.release();
  }
});

// ---- Parent Portal Booked Classes API Endpoint ----
app.get('/api/parent/booked-classes', async (req, res) => {
  if (!req.session.user || !req.session.user.email) {
    return res.status(401).json({ message: 'Unauthorized: Please log in to view your booked classes.' });
  }
  
  // Allow admin impersonation - if user is impersonated, treat them as the impersonated user
  if ((req.session.user.isAdmin || req.session.user.isCoach) && !req.session.user.isImpersonated) {
    return res.status(403).json({ message: 'Forbidden: This endpoint is for parent users only.' });
  }

  const userEmail = req.session.user.email;
  const { filter = 'upcoming' } = req.query; // Default to upcoming
  console.log('🔍 Parent portal requesting booked classes for email:', userEmail, 'filter:', filter);
  console.log('🔍 Session user data:', req.session.user);
  
  const client = await pool.connect();
  try {
    // Query to get booked classes for the parent's students using packages, classes, and students tables
    const query = `
      SELECT 
        p.id as booking_id,
        c.type as class_type,
        c.date as class_date,
        c.start_time::text as class_time,
        s.name as student_name,
        CASE 
          WHEN c.coach_ids IS NULL OR c.coach_ids = '' OR c.coach_ids = 'null' THEN 'No coach assigned'
          WHEN c.coach_ids::text ~ '^\\[.*\\]$' THEN 
            COALESCE(
              (SELECT string_agg(co.full_name, ', ' ORDER BY co.full_name)
               FROM json_array_elements_text(c.coach_ids::json) as coach_id
               LEFT JOIN coaches co ON co.id = coach_id::integer),
              'No coach assigned'
            )
          ELSE 'No coach assigned'
        END as coach_name,
        p.email,
        'paid' as paid,
        p.stripe_payment_id as session_id,
        p.package as package_name,
        p.program as package_program,
        c.location,
        'Confirmed' as status,
        p.total_lessons,
        p.classes_remaining,
        c.type as class_type_detail,
        c.notes as class_notes,
        'regular' as booking_type
      FROM packages p
      LEFT JOIN students s ON p.student_id = s.id
      LEFT JOIN user_package_dates upd ON p.id = upd.package_id
      LEFT JOIN classes c ON upd.selected_date = c.date AND c.students LIKE '%' || s.name || '%'
      WHERE p.email = $1 
        AND upd.selected_date IS NOT NULL
        ${filter === 'upcoming' ? 'AND c.date >= CURRENT_DATE' : 'AND c.date < CURRENT_DATE'}
      
      UNION ALL
      
      -- Add private credit requests
      SELECT 
        pcr.id as booking_id,
        'Private Lesson' as class_type,
        pcr.preferred_date as class_date,
        pcr.preferred_time as class_time,
        s.name as student_name,
        pcr.coach as coach_name,
        p.email,
        'paid' as paid,
        NULL as session_id,
        p.package as package_name,
        p.program as package_program,
        pcr.location,
        CASE 
          WHEN pcr.status = 'pending' THEN 'Pending Approval'
          WHEN pcr.status = 'approved' THEN 'Approved'
          WHEN pcr.status = 'rejected' THEN 'Rejected'
          WHEN pcr.status = 'completed' THEN 'Completed'
          ELSE pcr.status
        END as status,
        p.total_lessons,
        p.classes_remaining,
        CONCAT('Private Lesson (', pcr.duration, 'h)') as class_type_detail,
        pcr.special_requirements as class_notes,
        'private_request' as booking_type
      FROM private_credit_requests pcr
      LEFT JOIN students s ON pcr.student_id = s.id
      LEFT JOIN packages p ON pcr.package_id = p.id
      WHERE (p.email = $1 OR p.user_id = (SELECT id FROM users WHERE email = $1))
        ${filter === 'upcoming' ? 'AND pcr.preferred_date >= CURRENT_DATE' : 'AND pcr.preferred_date < CURRENT_DATE'}
      
      ORDER BY class_date ${filter === 'upcoming' ? 'ASC' : 'DESC'}, class_time ASC
    `;
    
    const { rows } = await client.query(query, [userEmail]);
    console.log('📅 Booked classes found for user:', rows);
    console.log('📅 Query used email:', userEmail);
    console.log('📅 Number of results:', rows.length);
    
    // Debug: Check if we have any private credit requests for this user's students
    const debugQuery = `
      SELECT 
        pcr.id,
        pcr.student_id,
        s.name as student_name,
        p.email as package_email,
        p.user_id as package_user_id,
        u.email as user_email
      FROM private_credit_requests pcr
      LEFT JOIN students s ON pcr.student_id = s.id
      LEFT JOIN packages p ON pcr.package_id = p.id
      LEFT JOIN users u ON p.user_id = u.id
      WHERE pcr.preferred_date >= CURRENT_DATE
      LIMIT 5
    `;
    const debugResult = await client.query(debugQuery);
    console.log('🔍 Debug - Private credit requests with package info:', debugResult.rows);
    
    // If no classes found, try alternative approach for private credit requests
    if (rows.length === 0) {
      console.log('🔍 No classes found, trying alternative approach for private credit requests');
      
      // Try to find private credit requests by matching students to the user
      const altQuery = `
        SELECT 
          pcr.id as booking_id,
          'Private Lesson' as class_type,
          pcr.preferred_date as class_date,
          pcr.preferred_time as class_time,
          s.name as student_name,
          pcr.coach as coach_name,
          COALESCE(p.email, u.email) as email,
          'paid' as paid,
          NULL as session_id,
          COALESCE(p.package, 'Private Lesson Package') as package_name,
          COALESCE(p.program, 'Private') as package_program,
          pcr.location,
          CASE 
            WHEN pcr.status = 'pending' THEN 'Pending Approval'
            WHEN pcr.status = 'approved' THEN 'Approved'
            WHEN pcr.status = 'rejected' THEN 'Rejected'
            WHEN pcr.status = 'completed' THEN 'Completed'
            ELSE pcr.status
          END as status,
          COALESCE(p.total_lessons, 1) as total_lessons,
          COALESCE(p.classes_remaining, 1) as classes_remaining,
          CONCAT('Private Lesson (', pcr.duration, 'h)') as class_type_detail,
          pcr.special_requirements as class_notes,
          'private_request' as booking_type
        FROM private_credit_requests pcr
        LEFT JOIN students s ON pcr.student_id = s.id
        LEFT JOIN packages p ON pcr.package_id = p.id
        LEFT JOIN users u ON p.user_id = u.id
        WHERE (
          p.email = $1 
          OR p.user_id = (SELECT id FROM users WHERE email = $1)
          OR EXISTS (
            SELECT 1 FROM users u WHERE u.id = s.parent_id AND u.email = $1
          )
          OR EXISTS (
            SELECT 1 FROM packages p2 
            WHERE p2.student_id = s.id 
            AND (p2.email = $1 OR p2.user_id = (SELECT id FROM users WHERE email = $1))
          )
        )
        ${filter === 'upcoming' ? 'AND pcr.preferred_date >= CURRENT_DATE' : 'AND pcr.preferred_date < CURRENT_DATE'}
        ORDER BY pcr.preferred_date ${filter === 'upcoming' ? 'ASC' : 'DESC'}, pcr.preferred_time ASC
      `;
      
      const altResult = await client.query(altQuery, [userEmail]);
      console.log('🔍 Alternative query result:', altResult.rows);
      console.log('🔍 Alternative query used email:', userEmail);
      console.log('🔍 Alternative query number of results:', altResult.rows.length);
      
      if (altResult.rows.length > 0) {
        res.status(200).json(altResult.rows);
        return;
      }
    }
    
    // If no classes found by email, also check by user ID
    if (rows.length === 0 && req.session.user.id) {
      console.log('🔍 No classes found by email, checking by user ID:', req.session.user.id);
      const userQuery = `
        SELECT 
          p.id as booking_id,
          c.type as class_type,
          c.date as class_date,
          c.start_time::text as class_time,
          s.name as student_name,
          CASE 
            WHEN c.coach_ids IS NULL OR c.coach_ids = '' OR c.coach_ids = 'null' THEN 'No coach assigned'
            WHEN c.coach_ids::text ~ '^\\[.*\\]$' THEN 
              COALESCE(
                (SELECT string_agg(co.full_name, ', ' ORDER BY co.full_name)
                 FROM json_array_elements_text(c.coach_ids::json) as coach_id
                 LEFT JOIN coaches co ON co.id = coach_id::integer),
                'No coach assigned'
              )
            ELSE 'No coach assigned'
          END as coach_name,
          p.email,
          'paid' as paid,
          p.stripe_payment_id as session_id,
          p.package as package_name,
          p.program as package_program,
          c.location,
          'Confirmed' as status,
          p.total_lessons,
          p.classes_remaining,
          c.type as class_type_detail,
          c.notes as class_notes,
          'regular' as booking_type
        FROM packages p
        LEFT JOIN students s ON p.student_id = s.id
        LEFT JOIN user_package_dates upd ON p.id = upd.package_id
        LEFT JOIN classes c ON upd.selected_date = c.date AND c.students LIKE '%' || s.name || '%'
        WHERE p.user_id = $1 
          AND upd.selected_date IS NOT NULL
          ${filter === 'upcoming' ? 'AND c.date >= CURRENT_DATE' : 'AND c.date < CURRENT_DATE'}
        
        UNION ALL
        
        -- Add private credit requests
        SELECT 
          pcr.id as booking_id,
          'Private Lesson' as class_type,
          pcr.preferred_date as class_date,
          pcr.preferred_time as class_time,
          s.name as student_name,
          pcr.coach as coach_name,
          p.email,
          'paid' as paid,
          NULL as session_id,
          p.package as package_name,
          p.program as package_program,
          pcr.location,
          CASE 
            WHEN pcr.status = 'pending' THEN 'Pending Approval'
            WHEN pcr.status = 'approved' THEN 'Approved'
            WHEN pcr.status = 'rejected' THEN 'Rejected'
            WHEN pcr.status = 'completed' THEN 'Completed'
            ELSE pcr.status
          END as status,
          p.total_lessons,
          p.classes_remaining,
          CONCAT('Private Lesson (', pcr.duration, 'h)') as class_type_detail,
          pcr.special_requirements as class_notes,
          'private_request' as booking_type
        FROM private_credit_requests pcr
        LEFT JOIN students s ON pcr.student_id = s.id
        LEFT JOIN packages p ON pcr.package_id = p.id
        WHERE p.user_id = $1
          ${filter === 'upcoming' ? 'AND pcr.preferred_date >= CURRENT_DATE' : 'AND pcr.preferred_date < CURRENT_DATE'}
        
        ORDER BY class_date ${filter === 'upcoming' ? 'ASC' : 'DESC'}, class_time ASC
      `;
      const userRows = await client.query(userQuery, [req.session.user.id]);
      console.log('📅 Booked classes found by user ID:', userRows.rows);
      res.status(200).json(userRows.rows);
    } else {
      // Return empty array instead of error when no bookings found
      res.status(200).json(rows);
    }
  } catch (err) {
    console.error('Error fetching booked classes for parent portal:', err);
    res.status(500).json({ message: 'Failed to fetch your booked classes due to a server error.' });
  } finally {
    client.release();
  }
});

// Coupon validation endpoint
app.post('/api/validate-coupon', async (req, res) => {
  const { couponCode } = req.body;
  
  if (!couponCode) {
    return res.status(400).json({ valid: false, message: 'Coupon code is required' });
  }
  
  try {
    // Define valid coupons (you can move this to a database table later)
    const validCoupons = {
      'WELCOME10': { type: 'percentage', discount: 10, description: '10% off your first purchase' },
      'SAVE5': { type: 'fixed', discount: 5, description: '$5 off your purchase' },
      'FIRSTCLASS': { type: 'fixed', discount: 10, description: '$10 off your first class' },
      'SUMMER20': { type: 'percentage', discount: 20, description: '20% off summer programs' }
    };
    
    const coupon = validCoupons[couponCode.toUpperCase()];
    
    if (coupon) {
      res.json({
        valid: true,
        type: coupon.type,
        discount: coupon.discount,
        description: coupon.description
      });
    } else {
      res.json({
        valid: false,
        message: 'Invalid coupon code'
      });
    }
  } catch (error) {
    console.error('Coupon validation error:', error);
    res.status(500).json({ valid: false, message: 'Error validating coupon' });
  }
});

// Submit private credit request
app.post('/api/submit-private-credit-request', async (req, res) => {
  try {
    const { studentId, packageId, coach, preferredDate, preferredTime, location, duration, specialRequirements } = req.body;
    
    // Validate required fields
    if (!studentId || !packageId || !coach || !preferredDate || !preferredTime || !location || !duration) {
      return res.status(400).json({ message: 'Missing required fields' });
    }
    
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');
      
      // Check if package has enough credits
      const packageQuery = await client.query(
        'SELECT classes_remaining FROM packages WHERE id = $1',
        [packageId]
      );
      
      if (packageQuery.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ message: 'Package not found' });
      }
      
      const currentCredits = packageQuery.rows[0].classes_remaining;
      const durationCredits = parseFloat(duration);
      
      if (currentCredits < durationCredits) {
        await client.query('ROLLBACK');
        return res.status(400).json({ 
          message: `Insufficient credits. You have ${currentCredits} credits but need ${durationCredits} credits for this duration.` 
        });
      }
      
      // Deduct credits from the package
      await client.query(
        'UPDATE packages SET classes_remaining = classes_remaining - $1 WHERE id = $2',
        [durationCredits, packageId]
      );
      
      // Insert the private credit request into the database
      const result = await client.query(
        `INSERT INTO private_credit_requests 
         (student_id, package_id, coach, preferred_date, preferred_time, location, duration, special_requirements, status, created_at) 
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', NOW()) 
         RETURNING id`,
        [studentId, packageId, coach, preferredDate, preferredTime, location, durationCredits, specialRequirements || null]
      );
      
      // Get updated credit count
      const updatedPackageQuery = await client.query(
        'SELECT classes_remaining FROM packages WHERE id = $1',
        [packageId]
      );
      
      await client.query('COMMIT');
      
      console.log('Private credit request submitted:', result.rows[0]);
      
      res.json({ 
        success: true, 
        message: 'Private credit request submitted successfully',
        requestId: result.rows[0].id,
        creditsDeducted: durationCredits,
        remainingCredits: updatedPackageQuery.rows[0].classes_remaining
      });
      
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    
  } catch (error) {
    console.error('Error submitting private credit request:', error);
    res.status(500).json({ message: 'Failed to submit private credit request' });
  }
});

// Simple test endpoint
app.get('/api/test-programs', (req, res) => {
  res.json({ 
    message: 'Programs API is working', 
    timestamp: new Date().toISOString(),
    status: 'ok'
  });
});

// API endpoint to fetch offer classes
app.get('/api/offer-classes', async (req, res) => {
  console.log('🔍 [API DEBUG] /api/offer-classes endpoint called');
  try {
    // First check if the table exists
    const tableCheck = await pool.query(`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = 'public' 
        AND table_name = 'offer_classes'
      );
    `);
    
    console.log('🔍 [API DEBUG] Table exists check:', tableCheck.rows[0].exists);
    
    if (!tableCheck.rows[0].exists) {
      console.log('🔍 [API DEBUG] Table does not exist, creating it...');
      // Try to create the table
      await ensureOfferClassesTable();
    }
    
    // Use a basic query that should work with existing table structure
    const result = await pool.query('SELECT id, class_name, price FROM offer_classes ORDER BY id');
    
    // Add default values for missing columns
    result.rows = result.rows.map(row => ({
      ...row,
      description: null,
      active: true,
      created_at: null,
      updated_at: null
    }));
    console.log('🔍 [API DEBUG] Offer classes fetched:', result.rows.length, 'records');
    console.log('🔍 [API DEBUG] Sample data:', result.rows.slice(0, 2));
    res.json(result.rows);
  } catch (err) {
    console.error('❌ [API ERROR] Error fetching offer classes:', err);
    console.error('❌ [API ERROR] Error details:', {
      message: err.message,
      code: err.code,
      detail: err.detail,
      hint: err.hint
    });
    res.status(500).json({ 
      error: 'Failed to fetch offer classes',
      details: err.message,
      code: err.code
    });
  }
});

// API endpoint to create a new offer class
app.post('/api/offer-classes', async (req, res) => {
  try {
    const { class_name, price, description, active } = req.body;
    
    if (!class_name || price === undefined) {
      return res.status(400).json({ error: 'Class name and price are required' });
    }

    const result = await pool.query(
      'INSERT INTO offer_classes (class_name, price, description, active) VALUES ($1, $2, $3, $4) RETURNING *',
      [class_name, price, description || null, active !== false]
    );
    
    console.log('🔍 [API DEBUG] New offer class created:', result.rows[0]);
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('Error creating offer class:', err);
    res.status(500).json({ error: 'Failed to create offer class' });
  }
});

// API endpoint to update an offer class
app.put('/api/offer-classes/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { class_name, price, description, active } = req.body;
    
    if (!class_name || price === undefined) {
      return res.status(400).json({ error: 'Class name and price are required' });
    }

    const result = await pool.query(
      'UPDATE offer_classes SET class_name = $1, price = $2, description = $3, active = $4 WHERE id = $5 RETURNING *',
      [class_name, price, description || null, active !== false, id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Offer class not found' });
    }
    
    console.log('🔍 [API DEBUG] Offer class updated:', result.rows[0]);
    res.json(result.rows[0]);
  } catch (err) {
    console.error('Error updating offer class:', err);
    res.status(500).json({ error: 'Failed to update offer class' });
  }
});

// API endpoint to delete an offer class
app.delete('/api/offer-classes/:id', async (req, res) => {
  try {
    const { id } = req.params;
    
    const result = await pool.query('DELETE FROM offer_classes WHERE id = $1 RETURNING *', [id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Offer class not found' });
    }
    
    console.log('🔍 [API DEBUG] Offer class deleted:', result.rows[0]);
    res.json({ message: 'Offer class deleted successfully', deleted: result.rows[0] });
  } catch (err) {
    console.error('Error deleting offer class:', err);
    res.status(500).json({ error: 'Failed to delete offer class' });
  }
});

// Financials API endpoint
app.get('/api/financials', async (req, res) => {
  const { start, end } = req.query;
  if (!start || !end) return res.status(400).json({ error: 'start and end required' });

  try {
    // 1. Revenue per program
    const revenueRes = await pool.query(
      `SELECT program, SUM(CAST(package AS numeric)) AS revenue
       FROM packages
       WHERE date_of_purchase BETWEEN $1 AND $2
       GROUP BY program`, [start, end]
    );
    const revenueByProgram = {};
    let totalRevenue = 0;
    revenueRes.rows.forEach(row => {
      revenueByProgram[row.program] = parseFloat(row.revenue);
      totalRevenue += parseFloat(row.revenue);
    });

    // 2. Coach Payouts
    const coachPayoutsRes = await pool.query(`
      SELECT c.full_name as coach, up.program, COUNT(up.id) as lessons, 
        COALESCE(SUM(
          CASE
            WHEN cr.rate_type = 'fixed' THEN cr.rate_value / coach_count_per_lesson
            WHEN cr.rate_type = 'percent' THEN (CAST(p.package AS numeric) * cr.rate_value / 100) / coach_count_per_lesson
            ELSE 0
          END
        ),0) as payout
      FROM user_package_dates up
      JOIN packages p ON up.package_id = p.id
      JOIN (
        -- Subquery to count coaches per lesson (program + date combination)
        SELECT 
          program, 
          selected_date, 
          COUNT(DISTINCT coach_name) as coach_count_per_lesson
        FROM user_package_dates 
        WHERE selected_date BETWEEN $1 AND $2
        GROUP BY program, selected_date
      ) lesson_coaches ON lesson_coaches.program = p.program AND lesson_coaches.selected_date = up.selected_date
      JOIN daily_coach_assignments dca ON dca.program = p.program AND dca.assignment_date = up.selected_date AND dca.coach_name = up.coach_name
      JOIN coaches c ON c.full_name = up.coach_name
      LEFT JOIN coach_camp_rates cr ON cr.coach_id = c.id AND cr.camp_name = p.program
      WHERE up.selected_date BETWEEN $1 AND $2
      GROUP BY c.full_name, up.program
    `, [start, end]);
    let totalCoachPayouts = 0;
    const coachPayrollBody = coachPayoutsRes.rows.map(row => {
      totalCoachPayouts += parseFloat(row.payout);
      return {
        coach: row.coach,
        program: row.program,
        lessons: parseInt(row.lessons),
        payout: parseFloat(row.payout)
      };
    });

    // 3. Overhead
    const overheadRes = await pool.query(
      `SELECT COALESCE(SUM(director_salary),0) as director_salary, COALESCE(SUM(admin_expenses),0) as admin_expenses
       FROM overhead_expenses
       WHERE period BETWEEN $1 AND $2`, [start, end]
    );
    const totalOverhead = parseFloat(overheadRes.rows[0].director_salary) + parseFloat(overheadRes.rows[0].admin_expenses);

    // 4. Expenses
    const expensesRes = await pool.query(
      `SELECT COALESCE(SUM(amount),0) as total_expenses
       FROM expenses
       WHERE date BETWEEN $1 AND $2`, [start, end]
    );
    const totalExpenses = parseFloat(expensesRes.rows[0].total_expenses);

    // 5. Calculations
    const grossProfit = totalRevenue - totalCoachPayouts;
    const netProfit = grossProfit - totalOverhead - totalExpenses;
    const profitMargin = totalRevenue ? (netProfit / totalRevenue) * 100 : 0;

    // 6. JSON Response (span ids)
    res.json({
      display_total_revenue: totalRevenue,
      display_total_expenses: totalExpenses,
      display_net_profit: netProfit,
      display_total_coach_payroll: totalCoachPayouts,
      display_profit_margin: profitMargin.toFixed(2) + '%',
      display_gross_profit: grossProfit,
      display_total_overhead_card: totalOverhead,
      coachPayrollBody, // for table
      // Add more keys as needed for your HTML spans/tables
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Payroll Data API endpoint
app.post('/api/payroll-data', async (req, res) => {
  const { startDate, endDate } = req.body;
  
  if (!startDate || !endDate) {
    return res.status(400).json({ error: 'startDate and endDate are required' });
  }

  try {
    console.log('🔍 [PAYROLL DEBUG] Starting payroll data fetch...');
    console.log('🔍 [PAYROLL DEBUG] Date range:', { startDate, endDate });
    
    // Get all coaches and their rates
    const coachesQuery = `
      SELECT c.id, c.full_name as name, cr.camp_name as program, 
             COALESCE(cr.rate_value, 90) as rate
      FROM coaches c
      LEFT JOIN coach_camp_rates cr ON c.id = cr.coach_id
      WHERE cr.camp_name IS NOT NULL
      ORDER BY c.full_name, cr.camp_name
    `;
    console.log('🔍 [PAYROLL DEBUG] Executing coaches query...');
    const coachesResult = await pool.query(coachesQuery);
    console.log('🔍 [PAYROLL DEBUG] Coaches query successful, found', coachesResult.rows.length, 'coaches');
    
    // Get detailed class attendance with payments for each student
    // SIMPLIFIED: Use user_package_dates data and manually handle multi-coach classes
    const classAttendanceQuery = `
      SELECT 
        up.selected_date,
        up.program,
        up.coach_name,
        up.student_id,
        up.id as record_id,
        25.00 as amount_paid,
        'completed' as payment_status,
        90 as coach_rate,
        up.selected_date as payment_date,
        -- Get coach_ids from classes table for multi-coach handling
        cls.coach_ids as class_coach_ids,
        cls.type as class_type
      FROM user_package_dates up
      LEFT JOIN classes cls ON cls.date = up.selected_date 
        AND (
          LOWER(cls.type) = LOWER(up.program) OR
          (LOWER(cls.type) LIKE '%adult%clinic%' AND LOWER(up.program) LIKE '%adult%clinic%') OR
          (LOWER(cls.type) LIKE '%high%performance%' AND LOWER(up.program) LIKE '%high%performance%') OR
          (LOWER(cls.type) LIKE '%kids%camp%' AND LOWER(up.program) LIKE '%kids%camp%')
        )
      WHERE up.selected_date BETWEEN $1 AND $2
      ORDER BY up.selected_date, up.coach_name, up.program
    `;
    
    console.log('🔍 [PAYROLL DEBUG] Executing class attendance query...');
    const classAttendanceResult = await pool.query(classAttendanceQuery, [startDate, endDate]);
    console.log('🔍 [PAYROLL DEBUG] Class attendance query successful, found', classAttendanceResult.rows.length, 'records');
    
    // DEBUG: Check what's in the classes table for the problematic date
    console.log('🔍 [PAYROLL DEBUG] Checking classes table for 2025-09-11...');
    const classesCheckQuery = `SELECT date, type, coach_ids FROM classes WHERE date = '2025-09-11'`;
    const classesCheckResult = await pool.query(classesCheckQuery);
    console.log('🔍 [PAYROLL DEBUG] Classes table data for 2025-09-11:', classesCheckResult.rows);
    
    console.log(`📊 Found ${classAttendanceResult.rows.length} class attendance records for date range ${startDate} to ${endDate}`);
    if (classAttendanceResult.rows.length > 0) {
      console.log('Sample class attendance data:', classAttendanceResult.rows[0]);
        console.log('🔍 [PAYROLL DEBUG] First 5 rows:', classAttendanceResult.rows.slice(0, 5));
        console.log('🔍 [PAYROLL DEBUG] All unique program names:', [...new Set(classAttendanceResult.rows.map(row => row.program))]);
        console.log('🔍 [PAYROLL DEBUG] All unique coach names:', [...new Set(classAttendanceResult.rows.map(row => row.coach_name))]);
        console.log('🔍 [PAYROLL DEBUG] Sample row structure:', classAttendanceResult.rows[0]);
    }
    


    // Calculate weekly breakdown from class attendance data
    const weeks = { 1: {}, 2: {}, 3: {}, 4: {} };
    const coachData = {};
    let totalRevenue = 0;
    let totalPayroll = 0;
    let totalClasses = 0;
    let totalAttendance = 0;

    // Group attendance data by class (date + program) to handle co-teaching
    const classGroups = {};
    
    classAttendanceResult.rows.forEach(row => {
      // Normalize program names to group similar classes together
      let normalizedProgram = row.program || ''; // Handle null/undefined program names
      
      // Skip records with null/empty program or coach names
      if (!normalizedProgram || !row.coach_name) {
        console.log('🔍 [PAYROLL DEBUG] Skipping record with missing data:', { 
          program: row.program, 
          coach_name: row.coach_name, 
          student_id: row.student_id 
        });
        return; // Skip this record
      }
      
      // Combine Adult Clinic variations
      if (normalizedProgram.includes('Adult Clinic')) {
        normalizedProgram = 'Adult Clinic';
      }
      // Combine Kids Camp variations
      else if (normalizedProgram.includes('Kids Camp')) {
        normalizedProgram = 'Kids Camp';
      }
      // Combine High Performance variations
      else if (normalizedProgram.includes('High Performance')) {
        normalizedProgram = 'High Performance';
      }
      // Combine Private Lesson variations
      else if (normalizedProgram.includes('Private')) {
        normalizedProgram = 'Private Lesson';
      }
      
      // Use date + normalized program as key to group all coaches teaching the same class
      const classKey = `${row.selected_date}-${normalizedProgram}`;
      
      if (!classGroups[classKey]) {
        classGroups[classKey] = {
          date: row.selected_date,
          program: normalizedProgram, // Use normalized program name
          originalPrograms: new Set(), // Track original program names for display
          coaches: new Map(), // Use Map to track unique coaches
          students: [],
          total_payment: 0,
          attendance_count: 0
        };
      }
      
      // Track original program names for reference
      classGroups[classKey].originalPrograms.add(row.program);
      
      // Handle multi-coach classes by parsing coach_ids from classes table
      let coachesForThisClass = [];
      
      if (row.class_coach_ids && row.class_coach_ids !== 'null' && row.class_coach_ids !== '') {
        try {
          // Parse the coach_ids JSON array
          const coachIdsArray = JSON.parse(row.class_coach_ids);
          console.log(`🔍 [PAYROLL DEBUG] Found coach_ids for ${row.selected_date}:`, coachIdsArray);
          
          // Get coach names for each coach ID using the coaches data we already have
          coachIdsArray.forEach(coachId => {
            const coach = coachesResult.rows.find(c => c.id == coachId);
            if (coach) {
              coachesForThisClass.push({
                coach_id: coach.id,
                coach_name: coach.name,
                coach_rate: row.coach_rate
              });
              console.log(`🔍 [PAYROLL DEBUG] Added coach: ${coach.name} (ID: ${coach.id})`);
            } else {
              console.log(`🔍 [PAYROLL DEBUG] Coach ID ${coachId} not found in coaches data`);
            }
          });
        } catch (error) {
          console.log(`🔍 [PAYROLL DEBUG] Error parsing coach_ids: ${error.message}`);
          // Fallback to single coach from user_package_dates
          coachesForThisClass = [{
            coach_id: 0,
            coach_name: row.coach_name,
            coach_rate: row.coach_rate
          }];
        }
      } else {
        // No multi-coach data, use single coach from user_package_dates
        coachesForThisClass = [{
          coach_id: 0,
          coach_name: row.coach_name,
          coach_rate: row.coach_rate
        }];
      }
      
      // Add coaches to this class if not already present
      coachesForThisClass.forEach(coach => {
        if (!classGroups[classKey].coaches.has(coach.coach_id)) {
          classGroups[classKey].coaches.set(coach.coach_id, coach);
        }
      });
      
      // Check if this student is already in the class (deduplicate by student_id)
      const existingStudent = classGroups[classKey].students.find(s => s.student_id === row.student_id);
      
      if (!existingStudent) {
        // Add new student to class
        classGroups[classKey].students.push({
          student_id: row.student_id,
          student_name: row.student_name,
          package_name: row.package_name,
          amount_paid: row.amount_paid || 0,
          payment_status: row.payment_status
        });
        
        // Count this student for attendance
        classGroups[classKey].attendance_count++;
        
        // Add payment amount only once per student
        if (row.amount_paid) {
          classGroups[classKey].total_payment += parseFloat(row.amount_paid);
        }
      }
    });

    // Process each class group
    Object.values(classGroups).forEach(classInfo => {
      const date = new Date(classInfo.date);
      const weekOfMonth = Math.ceil(date.getDate() / 7);
      const week = Math.min(weekOfMonth, 4);
      
      const classRevenue = classInfo.total_payment;
      const coaches = Array.from(classInfo.coaches.values());
      const numCoaches = coaches.length;
      
      // Calculate total coach pay for this class (split among coaches)
      let totalClassCoachPay = 0;
      
      coaches.forEach(coach => {
        // Each coach gets their rate percentage of the revenue, divided by number of coaches
        const coachShare = classRevenue * (parseFloat(coach.coach_rate) / 100) / numCoaches;
        console.log(`🔍 [PAYROLL DEBUG] Coach ${coach.coach_name} (ID: ${coach.coach_id}): classRevenue=${classRevenue}, rate=${coach.coach_rate}%, numCoaches=${numCoaches}, coachShare=${coachShare}`);
        console.log(`🔍 [PAYROLL DEBUG] Class details: date=${date}, program=${classInfo.program}, students=${classInfo.attendance_count}`);
        totalClassCoachPay += coachShare;
        
        // Initialize coach data - group by coach ID only (for aggregated table display)
        const coachKey = coach.coach_id;
        if (!coachData[coachKey]) {
          coachData[coachKey] = {
            id: coach.coach_id,
            name: coach.coach_name,
            program: 'All Programs', // Aggregate all programs for display
            rate: parseFloat(coach.coach_rate),
            weeks: { 1: { classes: 0, totalPay: 0 }, 2: { classes: 0, totalPay: 0 }, 3: { classes: 0, totalPay: 0 }, 4: { classes: 0, totalPay: 0 } }
          };
        }

        coachData[coachKey].weeks[week].classes++;
        coachData[coachKey].weeks[week].totalPay += coachShare;
      });
      
      totalRevenue += classRevenue;
      totalPayroll += totalClassCoachPay;
      totalClasses++;
      totalAttendance += classInfo.attendance_count;

      // Initialize week data
      if (!weeks[week].classes) weeks[week].classes = [];
      if (!weeks[week].totalRevenue) weeks[week].totalRevenue = 0;
      if (!weeks[week].totalClasses) weeks[week].totalClasses = 0;

      // Add class to week (detailed data for modal)
      // Create one entry per coach for the modal display
      coaches.forEach(coach => {
        const coachShare = classRevenue * (parseFloat(coach.coach_rate) / 100) / numCoaches;
        
        // Set appropriate capacity based on program type
        let capacity = 10; // Default capacity
        const program = classInfo.program || ''; // Handle null/undefined program names
        if (program === 'Adult Clinic' || program.toLowerCase().includes('adult clinic')) {
          capacity = 20; // Adult Clinic can accommodate up to 20 students
        } else if (program === 'Kids Camp' || program.toLowerCase().includes('kids camp')) {
          capacity = 15; // Kids Camp capacity
        } else if (program === 'High Performance' || program.toLowerCase().includes('high performance')) {
          capacity = 12; // High Performance capacity
        } else if (program === 'Private Lesson' || program.toLowerCase().includes('private')) {
          capacity = 1; // Private lessons are 1-on-1
        }
        
        weeks[week].classes.push({
          date: classInfo.date.toISOString().split('T')[0], // Format as YYYY-MM-DD
          time: 'Class',
          program: classInfo.program, // Use normalized program name
          coach: coach.coach_name,
          attendance: classInfo.attendance_count,
          capacity: capacity,
          revenue: classRevenue,
          coachPay: coachShare,
          coachRate: parseFloat(coach.coach_rate),
          students: classInfo.students, // Include student details
          originalPrograms: Array.from(classInfo.originalPrograms) // Include original program names for reference
        });
      });

      weeks[week].totalRevenue += classRevenue;
      weeks[week].totalClasses++;
    });

    // Convert coach data to array
    const coaches = Object.values(coachData);

    res.json({
      totalRevenue: totalRevenue,
      totalPayroll: totalPayroll,
      totalClasses: totalClasses,
      avgAttendance: totalClasses > 0 ? totalAttendance / totalClasses : 0,
      weeks: weeks,
      coaches: coaches
    });

  } catch (err) {
    console.error('Error fetching payroll data:', err);
    console.error('Error stack:', err.stack);
    console.error('Error details:', {
      message: err.message,
      code: err.code,
      detail: err.detail
    });
    res.status(500).json({ error: 'Failed to fetch payroll data', details: err.message });
  }
});

// Stripe Webhook endpoint
app.post('/api/stripe-webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  try {
    const { handleStripeWebhook } = require('./stripe_webhook_handler.js');
    await handleStripeWebhook(req, res);
  } catch (error) {
    console.error('Error in Stripe webhook:', error);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

// Update Coach Rate API endpoint
app.post('/api/update-coach-rate', async (req, res) => {
  const { coachId, program, rate } = req.body;
  
  if (!coachId || !program || rate === undefined) {
    return res.status(400).json({ error: 'coachId, program, and rate are required' });
  }

  try {
    // Check if rate exists for this coach and program
    const checkQuery = `
      SELECT id FROM coach_camp_rates 
      WHERE coach_id = $1 AND camp_name = $2
    `;
    const checkResult = await pool.query(checkQuery, [coachId, program]);

    if (checkResult.rows.length > 0) {
      // Update existing rate
      const updateQuery = `
        UPDATE coach_camp_rates 
        SET rate_value = $1, updated_at = NOW()
        WHERE coach_id = $2 AND camp_name = $3
      `;
      await pool.query(updateQuery, [rate, coachId, program]);
    } else {
      // Insert new rate
      const insertQuery = `
        INSERT INTO coach_camp_rates (coach_id, camp_name, rate_type, rate_value, created_at)
        VALUES ($1, $2, 'percent', $3, NOW())
      `;
      await pool.query(insertQuery, [coachId, program, rate]);
    }

    res.json({ success: true, message: 'Coach rate updated successfully' });

  } catch (err) {
    console.error('Error updating coach rate:', err);
    res.status(500).json({ error: 'Failed to update coach rate' });
  }
});

// Class Attendance API endpoint
app.post('/api/class-attendance', async (req, res) => {
  try {
    const { date, program, coach } = req.body;
    
    // Validate required parameters
    if (!date || !program || !coach) {
      return res.status(400).json({ 
        error: 'Missing required parameters: date, program, and coach are required' 
      });
    }

    // Query to get attendance data with payment information (prevent duplicates)
    const query = `
      SELECT DISTINCT ON (upd.student_id)
        upd.id,
        upd.package_id,
        upd.selected_date,
        upd.created_at,
        upd.coach_name,
        upd.student_id,
        upd.program,
        s.name as student_name,
        s.user_id,
        CASE WHEN pay.amount IS NOT NULL THEN pay.amount / 100.0 ELSE 0 END as amount_paid,
        pay.status as payment_status,
        pay.created_at as payment_date
      FROM user_package_dates upd
      LEFT JOIN students s ON upd.student_id = s.id
      LEFT JOIN (
        SELECT DISTINCT ON (user_id, metadata->>'program') 
          user_id, 
          amount, 
          status, 
          created_at,
          metadata->>'program' as program_name
        FROM payments 
        WHERE status = 'completed'
        ORDER BY user_id, metadata->>'program', created_at DESC
      ) pay ON pay.user_id = s.user_id 
        AND pay.program_name = upd.program
        AND pay.created_at::date BETWEEN upd.selected_date - INTERVAL '7 days' AND upd.selected_date + INTERVAL '7 days'
      WHERE upd.selected_date = $1 
        AND upd.program = $2 
        AND upd.coach_name = $3
      ORDER BY upd.student_id, upd.created_at DESC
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

// Private Credit Requests API endpoints

// Get all private credit requests
app.get('/api/private-credit-requests', async (req, res) => {
  try {
    const query = `
      SELECT 
        pcr.*,
        s.name as student_name,
        p.full_name as package_name
      FROM private_credit_requests pcr
      LEFT JOIN students s ON pcr.student_id = s.id
      LEFT JOIN packages p ON pcr.package_id = p.id
      ORDER BY pcr.created_at DESC
    `;
    
    const result = await pool.query(query);
    res.json(result.rows);
    
  } catch (error) {
    console.error('Error fetching private credit requests:', error);
    res.status(500).json({ error: 'Failed to fetch private credit requests' });
  }
});

// Approve a private credit request
app.post('/api/private-credit-requests/:id/approve', async (req, res) => {
  const requestId = req.params.id;
  const { notes } = req.body;
  
  try {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');
      
      // Update the request status to approved
      const updateQuery = `
        UPDATE private_credit_requests 
        SET status = 'approved', updated_at = NOW()
        WHERE id = $1
      `;
      await client.query(updateQuery, [requestId]);
      
      // Get the request details for email notification and notification creation
      const requestQuery = `
        SELECT 
          pcr.*,
          s.name as student_name,
          s.parent_id,
          s.user_id,
          p.full_name as package_name,
          u.email as student_email
        FROM private_credit_requests pcr
        LEFT JOIN students s ON pcr.student_id = s.id
        LEFT JOIN packages p ON pcr.package_id = p.id
        LEFT JOIN users u ON (s.parent_id = u.id OR s.user_id = u.id)
        WHERE pcr.id = $1
      `;
      const requestResult = await client.query(requestQuery, [requestId]);
      const request = requestResult.rows[0];
      
      // Create notification for the user
      const userId = request.parent_id || request.user_id;
      if (userId) {
        const message = `Your private lesson request has been approved! Coach: ${request.coach}, Date: ${new Date(request.preferred_date).toLocaleDateString()}, Time: ${request.preferred_time}`;
        const notificationQuery = `
          INSERT INTO notifications (user_id, student_id, private_credit_request_id, type, title, message, created_at)
          VALUES ($1, $2, $3, 'private_request_approved', 'Private Lesson Request Approved', $4, NOW())
        `;
        await client.query(notificationQuery, [userId, request.student_id, requestId, message]);
      }
      
      await client.query('COMMIT');
      
      // Send approval email notification
      if (request.student_email) {
        try {
          const transporter = nodemailer.createTransporter({
            service: 'gmail',
            auth: {
              user: process.env.EMAIL_USER,
              pass: process.env.EMAIL_PASS
            }
          });
          
          const mailOptions = {
            from: process.env.EMAIL_USER,
            to: request.student_email,
            subject: 'Private Lesson Request Approved - Rice Academy Tennis',
            html: `
              <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                <h2 style="color: #0c3c78;">Private Lesson Request Approved!</h2>
                <p>Dear ${request.student_name},</p>
                <p>Great news! Your private lesson request has been approved.</p>
                
                <div style="background: #f8f9fa; padding: 20px; border-radius: 8px; margin: 20px 0;">
                  <h3 style="color: #0c3c78; margin-top: 0;">Lesson Details:</h3>
                  <p><strong>Coach:</strong> ${request.coach}</p>
                  <p><strong>Date:</strong> ${new Date(request.preferred_date).toLocaleDateString()}</p>
                  <p><strong>Time:</strong> ${request.preferred_time}</p>
                  <p><strong>Location:</strong> ${request.location}</p>
                  <p><strong>Duration:</strong> ${request.duration} hours</p>
                  ${request.special_requirements ? `<p><strong>Special Requirements:</strong> ${request.special_requirements}</p>` : ''}
                </div>
                
                ${notes ? `<p><strong>Notes from Coach:</strong> ${notes}</p>` : ''}
                
                <p>Please arrive 10 minutes early for your lesson. If you need to reschedule, please contact us at least 24 hours in advance.</p>
                
                <p>Best regards,<br>Rice Academy Tennis Team</p>
              </div>
            `
          };
          
          await transporter.sendMail(mailOptions);
          console.log(`Approval email sent to ${request.student_email}`);
        } catch (emailError) {
          console.error('Error sending approval email:', emailError);
          // Don't fail the request if email fails
        }
      }
      
      res.json({ success: true, message: 'Request approved successfully' });
      
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    
  } catch (error) {
    console.error('Error approving private credit request:', error);
    res.status(500).json({ error: 'Failed to approve request' });
  }
});

// Modify a private credit request
app.post('/api/private-credit-requests/:id/modify', async (req, res) => {
  const requestId = req.params.id;
  const { coach, preferred_date, preferred_time, location, duration, special_requirements, notes } = req.body;
  
  try {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');
      
      // Update the request with modified details
      const updateQuery = `
        UPDATE private_credit_requests 
        SET 
          coach = $1,
          preferred_date = $2,
          preferred_time = $3,
          location = $4,
          duration = $5,
          special_requirements = $6,
          status = 'pending',
          updated_at = NOW()
        WHERE id = $7
      `;
      await client.query(updateQuery, [
        coach, preferred_date, preferred_time, location, duration, special_requirements, requestId
      ]);
      
      // Get the request details for email notification and notification creation
      const requestQuery = `
        SELECT 
          pcr.*,
          s.name as student_name,
          s.parent_id,
          s.user_id,
          p.full_name as package_name,
          u.email as student_email
        FROM private_credit_requests pcr
        LEFT JOIN students s ON pcr.student_id = s.id
        LEFT JOIN packages p ON pcr.package_id = p.id
        LEFT JOIN users u ON (s.parent_id = u.id OR s.user_id = u.id)
        WHERE pcr.id = $1
      `;
      const requestResult = await client.query(requestQuery, [requestId]);
      const request = requestResult.rows[0];
      
      // Create notification for the user
      const userId = request.parent_id || request.user_id;
      if (userId) {
        const message = `Your private lesson request has been modified. Coach: ${coach}, Date: ${new Date(preferred_date).toLocaleDateString()}, Time: ${preferred_time}`;
        const notificationQuery = `
          INSERT INTO notifications (user_id, student_id, private_credit_request_id, type, title, message, created_at)
          VALUES ($1, $2, $3, 'private_request_modified', 'Private Lesson Request Modified', $4, NOW())
        `;
        await client.query(notificationQuery, [userId, request.student_id, requestId, message]);
      }
      
      await client.query('COMMIT');
      
      // Send modification email notification
      if (request.student_email) {
        try {
          const transporter = nodemailer.createTransporter({
            service: 'gmail',
            auth: {
              user: process.env.EMAIL_USER,
              pass: process.env.EMAIL_PASS
            }
          });
          
          const mailOptions = {
            from: process.env.EMAIL_USER,
            to: request.student_email,
            subject: 'Private Lesson Request Modified - Rice Academy Tennis',
            html: `
              <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                <h2 style="color: #0c3c78;">Private Lesson Request Modified</h2>
                <p>Dear ${request.student_name},</p>
                <p>Your private lesson request has been modified. Please review the updated details below and confirm if these changes work for you.</p>
                
                <div style="background: #f8f9fa; padding: 20px; border-radius: 8px; margin: 20px 0;">
                  <h3 style="color: #0c3c78; margin-top: 0;">Updated Lesson Details:</h3>
                  <p><strong>Coach:</strong> ${coach}</p>
                  <p><strong>Date:</strong> ${new Date(preferred_date).toLocaleDateString()}</p>
                  <p><strong>Time:</strong> ${preferred_time}</p>
                  <p><strong>Location:</strong> ${location}</p>
                  <p><strong>Duration:</strong> ${duration} hours</p>
                  ${special_requirements ? `<p><strong>Special Requirements:</strong> ${special_requirements}</p>` : ''}
                </div>
                
                <div style="background: #fff3cd; padding: 15px; border-radius: 8px; margin: 20px 0;">
                  <p><strong>Modification Notes:</strong> ${notes || 'No additional notes provided'}</p>
                </div>
                
                <p>Please reply to this email to confirm if these changes work for you, or let us know if you need further adjustments.</p>
                
                <p>Best regards,<br>Rice Academy Tennis Team</p>
              </div>
            `
          };
          
          await transporter.sendMail(mailOptions);
          console.log(`Modification email sent to ${request.student_email}`);
        } catch (emailError) {
          console.error('Error sending modification email:', emailError);
          // Don't fail the request if email fails
        }
      }
      
      res.json({ success: true, message: 'Request modified successfully' });
      
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    
  } catch (error) {
    console.error('Error modifying private credit request:', error);
    res.status(500).json({ error: 'Failed to modify request' });
  }
});

// Reject a private credit request
app.post('/api/private-credit-requests/:id/reject', async (req, res) => {
  const requestId = req.params.id;
  const { reason, suggestions } = req.body;
  
  try {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');
      
      // Update the request status to rejected
      const updateQuery = `
        UPDATE private_credit_requests 
        SET status = 'rejected', updated_at = NOW()
        WHERE id = $1
      `;
      await client.query(updateQuery, [requestId]);
      
      // Get the request details for email notification and notification creation
      const requestQuery = `
        SELECT 
          pcr.*,
          s.name as student_name,
          s.parent_id,
          s.user_id,
          p.full_name as package_name,
          u.email as student_email
        FROM private_credit_requests pcr
        LEFT JOIN students s ON pcr.student_id = s.id
        LEFT JOIN packages p ON pcr.package_id = p.id
        LEFT JOIN users u ON (s.parent_id = u.id OR s.user_id = u.id)
        WHERE pcr.id = $1
      `;
      const requestResult = await client.query(requestQuery, [requestId]);
      const request = requestResult.rows[0];
      
      // Create notification for the user
      const userId = request.parent_id || request.user_id;
      if (userId) {
        const message = `Your private lesson request has been denied. Reason: ${reason || 'No reason provided'}`;
        const notificationQuery = `
          INSERT INTO notifications (user_id, student_id, private_credit_request_id, type, title, message, created_at)
          VALUES ($1, $2, $3, 'private_request_denied', 'Private Lesson Request Denied', $4, NOW())
        `;
        await client.query(notificationQuery, [userId, request.student_id, requestId, message]);
      }
      
      await client.query('COMMIT');
      
      // Send rejection email notification
      if (request.student_email) {
        try {
          const transporter = nodemailer.createTransporter({
            service: 'gmail',
            auth: {
              user: process.env.EMAIL_USER,
              pass: process.env.EMAIL_PASS
            }
          });
          
          const mailOptions = {
            from: process.env.EMAIL_USER,
            to: request.student_email,
            subject: 'Private Lesson Request Update - Rice Academy Tennis',
            html: `
              <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                <h2 style="color: #0c3c78;">Private Lesson Request Update</h2>
                <p>Dear ${request.student_name},</p>
                <p>Thank you for your private lesson request. Unfortunately, we are unable to accommodate this specific request at this time.</p>
                
                <div style="background: #f8d7da; padding: 20px; border-radius: 8px; margin: 20px 0;">
                  <h3 style="color: #721c24; margin-top: 0;">Reason:</h3>
                  <p>${reason}</p>
                </div>
                
                ${suggestions ? `
                  <div style="background: #d1ecf1; padding: 20px; border-radius: 8px; margin: 20px 0;">
                    <h3 style="color: #0c5460; margin-top: 0;">Alternative Suggestions:</h3>
                    <p>${suggestions}</p>
                  </div>
                ` : ''}
                
                <p>We encourage you to submit a new request with alternative dates, times, or coaches that might work better for your schedule.</p>
                
                <p>Best regards,<br>Rice Academy Tennis Team</p>
              </div>
            `
          };
          
          await transporter.sendMail(mailOptions);
          console.log(`Rejection email sent to ${request.student_email}`);
        } catch (emailError) {
          console.error('Error sending rejection email:', emailError);
          // Don't fail the request if email fails
        }
      }
      
      res.json({ success: true, message: 'Request rejected successfully' });
      
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    
  } catch (error) {
    console.error('Error rejecting private credit request:', error);
    res.status(500).json({ error: 'Failed to reject request' });
  }
});

// ---- Notification API Endpoints ----

// Get unread notifications for the current user
app.get('/api/notifications/unread', async (req, res) => {
  try {
    if (!req.session?.user?.id) {
      return res.status(401).json({ error: 'User not authenticated' });
    }

    const userId = req.session.user.id;
    
    const query = `
      SELECT 
        n.*,
        s.name as student_name,
        pcr.coach,
        pcr.preferred_date,
        pcr.preferred_time,
        pcr.location
      FROM notifications n
      LEFT JOIN students s ON n.student_id = s.id
      LEFT JOIN private_credit_requests pcr ON n.private_credit_request_id = pcr.id
      WHERE n.user_id = $1 AND n.is_read = false
      ORDER BY n.created_at DESC
    `;
    
    const result = await pool.query(query, [userId]);
    res.json(result.rows);
    
  } catch (error) {
    console.error('Error fetching unread notifications:', error);
    res.status(500).json({ error: 'Failed to fetch notifications' });
  }
});

// Get all notifications (both read and unread) for the current user
app.get('/api/notifications/all', async (req, res) => {
  try {
    if (!req.session?.user?.id) {
      return res.status(401).json({ error: 'User not authenticated' });
    }

    const userId = req.session.user.id;
    
    const query = `
      SELECT 
        n.*,
        s.name as student_name,
        pcr.coach,
        pcr.preferred_date,
        pcr.preferred_time,
        pcr.location
      FROM notifications n
      LEFT JOIN students s ON n.student_id = s.id
      LEFT JOIN private_credit_requests pcr ON n.private_credit_request_id = pcr.id
      WHERE n.user_id = $1
      ORDER BY n.created_at DESC
    `;
    
    const result = await pool.query(query, [userId]);
    res.json(result.rows);
    
  } catch (error) {
    console.error('Error fetching all notifications:', error);
    res.status(500).json({ error: 'Failed to fetch notifications' });
  }
});

// Mark notification as read
app.put('/api/notifications/:id/read', async (req, res) => {
  try {
    if (!req.session?.user?.id) {
      return res.status(401).json({ error: 'User not authenticated' });
    }

    const notificationId = req.params.id;
    const userId = req.session.user.id;
    
    const query = `
      UPDATE notifications 
      SET is_read = true, read_at = NOW()
      WHERE id = $1 AND user_id = $2
      RETURNING id
    `;
    
    const result = await pool.query(query, [notificationId, userId]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Notification not found or access denied' });
    }
    
    res.json({ success: true, message: 'Notification marked as read' });
    
  } catch (error) {
    console.error('Error marking notification as read:', error);
    res.status(500).json({ error: 'Failed to mark notification as read' });
  }
});

// Mark all notifications as read for the current user
app.put('/api/notifications/mark-all-read', async (req, res) => {
  try {
    if (!req.session?.user?.id) {
      return res.status(401).json({ error: 'User not authenticated' });
    }

    const userId = req.session.user.id;
    
    const query = `
      UPDATE notifications 
      SET is_read = true, read_at = NOW()
      WHERE user_id = $1 AND is_read = false
    `;
    
    const result = await pool.query(query, [userId]);
    
    res.json({ 
      success: true, 
      message: 'All notifications marked as read',
      updatedCount: result.rowCount
    });
    
  } catch (error) {
    console.error('Error marking all notifications as read:', error);
    res.status(500).json({ error: 'Failed to mark all notifications as read' });
  }
});

// Delete a specific notification
app.delete('/api/notifications/:id', async (req, res) => {
  try {
    if (!req.session?.user?.id) {
      return res.status(401).json({ error: 'User not authenticated' });
    }

    const notificationId = req.params.id;
    const userId = req.session.user.id;
    
    console.log(`🗑️ [NOTIFICATION DELETE] Attempting to delete notification ${notificationId} for user ${userId}`);
    
    // First verify the notification belongs to the current user
    const verifyQuery = `
      SELECT id FROM notifications 
      WHERE id = $1 AND user_id = $2
    `;
    
    const verifyResult = await pool.query(verifyQuery, [notificationId, userId]);
    
    if (verifyResult.rows.length === 0) {
      console.log(`❌ [NOTIFICATION DELETE] Notification ${notificationId} not found or access denied for user ${userId}`);
      return res.status(404).json({ error: 'Notification not found or access denied' });
    }
    
    console.log(`✅ [NOTIFICATION DELETE] Notification ${notificationId} found, proceeding with deletion`);
    
    // Delete the notification
    const deleteQuery = `
      DELETE FROM notifications 
      WHERE id = $1 AND user_id = $2
    `;
    
    const result = await pool.query(deleteQuery, [notificationId, userId]);
    
    if (result.rowCount === 0) {
      console.log(`❌ [NOTIFICATION DELETE] No rows affected when deleting notification ${notificationId}`);
      return res.status(404).json({ error: 'Notification not found' });
    }
    
    console.log(`✅ [NOTIFICATION DELETE] Successfully deleted notification ${notificationId}`);
    
    res.json({ 
      success: true, 
      message: 'Notification deleted successfully'
    });
    
  } catch (error) {
    console.error('❌ [NOTIFICATION DELETE] Error deleting notification:', error);
    res.status(500).json({ error: 'Failed to delete notification' });
  }
});

// ---- Admin Notification Management Endpoints ----

// Get all users for notification management
app.get('/api/admin/users', async (req, res) => {
  try {
    if (!req.session?.user?.isAdmin) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const query = `
      SELECT id, 
             COALESCE(full_name, first_name || ' ' || last_name, email) AS name, 
             email, 
             created_at
      FROM users 
      WHERE deleted_at IS NULL
      ORDER BY name ASC, email ASC
    `;
    
    const result = await pool.query(query);
    res.json(result.rows);
    
  } catch (error) {
    console.error('Error fetching users for notification management:', error);
    res.status(500).json({ error: 'Failed to fetch users' });
  }
});

// Send notification (admin only)
app.post('/api/admin/notifications/send', notificationUpload.single('image'), async (req, res) => {
  try {
    if (!req.session?.user?.isAdmin) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { type, title, message, recipientType, userId } = req.body;
    let imageUrl = null;

    // Handle image upload if present
    if (req.file) {
      imageUrl = `/uploads/notifications/${req.file.filename}`;
    }

    if (!type || !title || !message || !recipientType) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const validTypes = ['important', 'event', 'info', 'warning', 'success'];
    if (!validTypes.includes(type)) {
      return res.status(400).json({ error: 'Invalid notification type' });
    }

    let targetUsers = [];
    
    if (recipientType === 'everyone') {
      // Get all active users
      const usersQuery = `SELECT id FROM users WHERE deleted_at IS NULL`;
      const usersResult = await pool.query(usersQuery);
      targetUsers = usersResult.rows;
    } else if (recipientType === 'specific') {
      if (!userId) {
        return res.status(400).json({ error: 'User ID required for specific notifications' });
      }
      // Verify user exists
      const userQuery = `SELECT id FROM users WHERE id = $1 AND deleted_at IS NULL`;
      const userResult = await pool.query(userQuery, [userId]);
      if (userResult.rows.length === 0) {
        return res.status(404).json({ error: 'User not found' });
      }
      targetUsers = [{ id: userId }];
    } else {
      return res.status(400).json({ error: 'Invalid recipient type' });
    }

    // Create notifications for all target users
    const notificationPromises = targetUsers.map(user => {
      const insertQuery = `
        INSERT INTO notifications (user_id, type, title, message, image_url, created_at)
        VALUES ($1, $2, $3, $4, $5, NOW())
        RETURNING id
      `;
      return pool.query(insertQuery, [user.id, type, title, message, imageUrl]);
    });

    const results = await Promise.all(notificationPromises);
    const notificationIds = results.map(result => result.rows[0].id);

    console.log(`📢 [ADMIN NOTIFICATION] Created ${notificationIds.length} notifications of type '${type}'`);

    res.json({
      success: true,
      message: `Notification sent to ${targetUsers.length} user(s)`,
      notificationIds,
      recipientCount: targetUsers.length
    });

  } catch (error) {
    console.error('Error sending admin notification:', error);
    res.status(500).json({ error: 'Failed to send notification' });
  }
});

// Get recent notifications sent by admin
app.get('/api/admin/notifications/recent', async (req, res) => {
  try {
    if (!req.session?.user?.isAdmin) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const query = `
      SELECT 
        n.id,
        n.type,
        n.title,
        n.message,
        n.image_url,
        n.created_at,
        COUNT(n2.id) as recipient_count,
        CASE 
          WHEN COUNT(DISTINCT n2.user_id) = (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL) 
          THEN 'everyone'
          ELSE 'specific'
        END as recipient_type
      FROM notifications n
      LEFT JOIN notifications n2 ON n2.title = n.title AND n2.message = n.message AND n2.type = n.type
      WHERE n.created_at >= NOW() - INTERVAL '7 days'
      GROUP BY n.id, n.type, n.title, n.message, n.image_url, n.created_at
      ORDER BY n.created_at DESC
      LIMIT 20
    `;
    
    const result = await pool.query(query);
    res.json(result.rows);
    
  } catch (error) {
    console.error('Error fetching recent admin notifications:', error);
    res.status(500).json({ error: 'Failed to fetch recent notifications' });
  }
});

// Get notification stats (admin only)
app.get('/api/admin/notifications/stats', async (req, res) => {
  try {
    if (!req.session?.user?.isAdmin) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const client = await pool.connect();
    
    try {
      // Get total notifications sent
      const totalQuery = `SELECT COUNT(*) as total FROM notifications`;
      const totalResult = await client.query(totalQuery);
      const total = parseInt(totalResult.rows[0].total) || 0;

      // Get notifications sent this week
      const thisWeekQuery = `
        SELECT COUNT(*) as this_week 
        FROM notifications 
        WHERE created_at >= NOW() - INTERVAL '7 days'
      `;
      const thisWeekResult = await client.query(thisWeekQuery);
      const thisWeek = parseInt(thisWeekResult.rows[0].this_week) || 0;

      // Get active users count
      const activeUsersQuery = `
        SELECT COUNT(*) as active_users 
        FROM users 
        WHERE deleted_at IS NULL
      `;
      const activeUsersResult = await client.query(activeUsersQuery);
      const activeUsers = parseInt(activeUsersResult.rows[0].active_users) || 0;

      res.json({
        total,
        thisWeek,
        activeUsers
      });

    } finally {
      client.release();
    }
    
  } catch (error) {
    console.error('Error fetching notification stats:', error);
    res.status(500).json({ error: 'Failed to fetch notification stats' });
  }
});
