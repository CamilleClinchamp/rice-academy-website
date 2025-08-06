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

// PostgreSQL Pool Initialization
const pool = new Pool({
  host:     process.env.DB_HOST || 'localhost',
  port:    +(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME || 'rice_academy',
  user:     process.env.DB_USER || 'postgres',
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
});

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
pool.connect()
  .then(client => {
    console.log('✅ Database connection successful');
    client.release();
  })
  .catch(err => {
    console.error('❌ Database connection failed:', err.message);
    console.log('💡 Make sure your database is running and environment variables are set correctly');
    console.log('💡 Required environment variables: DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD');
    console.log('💡 For local development, you can use:');
    console.log('   DB_HOST=localhost');
    console.log('   DB_PORT=5432');
    console.log('   DB_NAME=rice_academy');
    console.log('   DB_USER=postgres');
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

// Call this function at startup
ensureExpensesSchema().catch(err => {
  console.error('Failed to ensure expenses schema:', err.stack);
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

// Session Store Initialization (using connect-pg-simple)
const sessionStore = new pgSession({
  pool: pool, // Pass the pool instance
  tableName: 'user_sessions',
  createTableIfMissing: true,
});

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
    const existingPayment = await client.query(
      'SELECT id FROM payments WHERE stripe_session_id = $1',
      [session.id]
    );

    if (existingPayment.rows.length > 0) {
      console.log(`⚠️ Session ${session.id} has already been processed. Skipping.`);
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
      const newUserResult = await client.query(
        'INSERT INTO users (email, full_name, phone) VALUES ($1, $2, $3) RETURNING id',
        [customerEmail, studentName || 'Unknown', metadataPhone || null]
      );
      userId = newUserResult.rows[0].id;
      console.log(`👤 Created new user ID: ${userId}`);
    }

    // Insert payment record with proper error handling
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
    
    if (isCartPurchase) {
      console.log('🛒 Processing cart purchase...');
      
      // Parse cart items from metadata
      let cartItems = [];
      try {
        if (session.metadata?.cart_items) {
          cartItems = JSON.parse(session.metadata.cart_items);
          console.log(`📦 Processing ${cartItems.length} items from cart purchase`);
        }
      } catch (parseError) {
        console.error('❌ Error parsing cart items:', parseError);
        cartItems = [];
      }
      
      // Process each item in the cart purchase
      for (let i = 0; i < cartItems.length; i++) {
        const item = cartItems[i];
        console.log(`📦 Processing cart item ${i + 1}/${cartItems.length}:`, item);
        
        // Create package for each cart item
        const packageResult = await createPackageFromStripeSession(session, client, {
          ...productInfo,
          // Override with item-specific data
          description: item.packageName || item.program,
          amountTotal: item.planPrice * 100, // Convert to cents
          quantity: 1,
          // Add item-specific metadata
          itemMetadata: {
            ...session.metadata,
            studentName: item.studentName,
            actualStudentName: item.studentName, // Add this for proper student linking
            program: item.program,
            packageDescription: item.packageName,
            packagePrice: item.planPrice,
            packageDuration: item.totalLessons || 1,
            totalLessons: item.totalLessons || 1,
            packageId: item.id,
            packageName: item.packageName,
            programName: item.program,
            attendeeName: item.studentName,
            lessonCount: item.totalLessons || 1,
            pricePerDay: item.planPrice,
            stripePriceId: item.stripePriceId,
            quantity: 1,
            totalPrice: item.planPrice,
          }
        });
        
        if (packageResult.success) {
          console.log(`📦 Cart package ${i + 1} created with ID: ${packageResult.packageId}`);
        } else {
          console.warn(`⚠️ Cart package ${i + 1} creation failed: ${packageResult.error}`);
        }
      }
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
        
        // Process the checkout session completion
        await handleCheckoutSessionCompleted(event.data.object);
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

// CORS setup
app.use(cors({
  origin: [
    'http://localhost:3000',                    // React front-end (dev)
    'http://localhost:8080',                    // Admin portal (dev)
    'https://rice-academy-website-1.onrender.com', // Deployed site
    'https://www.c2tennisacademy.com',          // Added current site origin
    // React Native development
    'http://localhost:19006',                   // Expo development
    'exp://localhost:19000',                    // Expo Go
    'http://192.168.1.108:19006',              // Local network (your actual IP)
    'http://192.168.1.108:3000',               // Local backend (your actual IP)
  ],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept'],
  exposedHeaders: ['Set-Cookie'], // Important for session cookies
}));
app.options('*', cors()); // Handle pre-flight requests for all routes

// Session Middleware
app.use(session({
  store: sessionStore, // Use the pg-backed store
  secret: process.env.SESSION_SECRET || 'test-secret', // Provide a default for testing
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'Lax', // Consider 'None' if cross-site and secure: true
    maxAge: 86400000 // 24 hours
  }
}));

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

// Middleware to ensure the user is a logged-in coach
const ensureCoach = (req, res, next) => {
    if (req.session && req.session.coachId && req.session.coachName) {
        next();
    } else {
        res.status(401).json({ message: 'Unauthorized: Coach access required. Please log in.' });
    }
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
  
  const mappedProgram = Object.entries(PRICE_IDS).find(([name, id]) => id === priceId);
  if (mappedProgram) {
    return mappedProgram[0]; // Return the program name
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
    if (program.includes('1/wk') || program.includes('1 per week')) {
      totalLessons = 1; // 1 class per week
    } else if (program.includes('day pass')) {
      totalLessons = 1; // Single day pass
    }
  }
  // Private lessons
  else if (program.includes('private') || program.includes('private lesson')) {
    totalLessons = 1; // Single private lesson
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
  
  console.log(`📊 [Lesson Calculation] Program: "${programName}" → ${totalLessons} lessons`);
  return totalLessons;
}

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
      const totalLessons = parseInt(charge.metadata?.totalLessons || charge.metadata?.lesson_count || '0', 10);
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
      await handleCheckoutSessionCompleted(mockSession);
      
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
        'SELECT id FROM packages WHERE stripe_payment_id = $1',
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
        WHERE stripe_payment_id IS NOT NULL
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
          const totalLessons = parseInt(charge.metadata?.totalLessons || charge.metadata?.lesson_count || '1', 10);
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
        WHERE stripe_payment_id IS NOT NULL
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
        WHERE full_name = $1 
        AND (package_ending_date IS NULL OR package_ending_date >= CURRENT_DATE);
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
app.get('/api/coach/lesson-plans', ensureCoach, async (req, res) => {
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

      // Extract metadata (same as webhook)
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
      let totalLessons = calculateTotalLessonsFromProgram(program);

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
    
    if (productInfo) {
      console.log('🔍 Using product information from line items for package creation');
      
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
    if (itemMetadata && itemMetadata.packageId) {
      // For cart items, check if this specific package was already created
      existingPackageResult = await client.query(
        'SELECT id FROM packages WHERE stripe_payment_id = $1 AND package = $2 AND full_name = $3',
        [session.id, itemMetadata.packageName || itemMetadata.program, itemMetadata.studentName]
      );
    } else {
      // For single purchases, check if any package exists for this session
      existingPackageResult = await client.query(
        'SELECT id FROM packages WHERE stripe_payment_id = $1',
        [session.id]
      );
    }

    if (existingPackageResult.rows.length > 0) {
      console.log(`ℹ️ Package already exists for session ${session.id}. Skipping duplicate insert.`);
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
    let totalLessons = calculateTotalLessonsFromProgram(finalProgram);

    // Set classes_remaining equal to total_lessons at creation
    let classesRemaining = totalLessons;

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
      account_owner_name: accountOwnerName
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


// ---- API Endpoint for User Search ----
app.get('/api/users', async (req, res) => {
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

// ---- API Endpoint for Admin User Search ----
app.get('/api/admin/users', async (req, res) => {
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

    // Retrieve the session from Stripe
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    
    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }

    const client = await pool.connect();
    try {
      const result = await createPackageFromStripeSession(session, client);
      
      if (result.success) {
        res.json(result);
      } else {
        res.status(400).json(result);
      }
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('Error in test package creation:', error);
    res.status(500).json({ error: error.message });
  }
});

// ---- User and Auth Routes ----
app.post('/api/register', async (req, res) => {
  const { first_name, last_name, email, phone, username, password, students } = req.body;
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
    const userInsert = await client.query(
      `INSERT INTO users (first_name, last_name, email, phone, username, password_hash)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [first_name, last_name, email, phone, username, hash]
    );
    const userId = userInsert.rows[0].id;
    if (students && students.length) {
      const studentInsertPromises = students.map(student =>
        client.query(
          `INSERT INTO students (parent_id, user_id, name, relationship) VALUES ($1, $1, $2, $3)`, 
          [userId, student.name, student.relationship]
        )
      );
      await Promise.all(studentInsertPromises);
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
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).send('Missing credentials.');
  try {
    const { rows } = await pool.query('SELECT * FROM users WHERE username = $1 OR email = $1', [username]);
    if (!rows.length || !(await bcrypt.compare(password, rows[0].password_hash))) {
      return res.status(401).send('Invalid credentials.');
    }
    const isAdmin = rows[0].is_admin === true || rows[0].is_admin === 1;
    req.session.user = {
      id: rows[0].id,
      email: rows[0].email,
      username: rows[0].username,
      isAdmin,
      firstName: rows[0].first_name,
      lastName: rows[0].last_name,
      phone: rows[0].phone
    };
    const responseData = { 
      id: rows[0].id,
      firstName: rows[0].first_name,
      lastName: rows[0].last_name,
      email: rows[0].email,
      phone: rows[0].phone,
      isAdmin,
      isCoach: false 
    };
    console.log('🔍 Login response data:', responseData);
    res.status(200).json(responseData);
  } catch (err) {
    console.error(err);
    res.status(500).send('Login error.');
  }
});

app.post('/api/coach/login', async (req, res) => {
  const { username, password } = req.body;
  try {
    const { rows } = await pool.query('SELECT id, full_name, password_hash FROM coaches WHERE username = $1', [username]);
    if (!rows.length || !(await bcrypt.compare(password, rows[0].password_hash))) {
      return res.status(401).send('Invalid coach credentials.');
    }
    req.session.coachId = rows[0].id;
    req.session.coachName = rows[0].full_name;
    console.log('✅ Coach logged in:', rows[0].full_name);
    res.json({ fullName: rows[0].full_name });
  } catch (err) {
    console.error('Server error during coach login.', err);
    res.status(500).send('Server error during coach login.');
  }
});

app.post('/api/logout', (req, res) => {
  req.session.destroy((err) => { 
    if (err) {
      console.error('Failed to destroy session during logout:', err);
      return res.status(500).send('Could not log out.');
    }
    res.status(200).send('Logged out');
  });
});

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'Server is running' });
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
        relationship: 'Self',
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
    console.log('🔍 Check session: User session found - ID:', user.id, 'Name:', user.full_name);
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
  res.status(401).json({ loggedIn: false });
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
  // Ensure this endpoint is for parent users, not admins or coaches
  if (req.session.user.isAdmin || req.session.user.isCoach) {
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
      // Assuming 'students' table has 'id' (student's PK), 'name' (student's name),
      // and 'parent_id' (FK to users.id, representing the parent_user_id)
      const query = `
        SELECT id, name AS student_name, parent_id, user_id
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
app.get('/api/coach/dashboard/financials', ensureCoach, async (req, res) => {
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
app.get('/api/parent/remaining-lessons', async (req, res) => {
  if (!req.session.user || !req.session.user.id || !req.session.user.email) {
    return res.status(401).json({ message: 'Unauthorized: Please log in.' });
  }
  if (req.session.user.isAdmin || req.session.coachId) {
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
  if (req.session.user.isAdmin || req.session.coachId) {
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
      client.release();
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
    
    client.release();
    res.json(messageData[0]);
  } catch (err) {
    console.error('Error sending message:', err);
    res.status(500).json({ error: 'Failed to send message' });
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
    console.log(`✅ [CHA