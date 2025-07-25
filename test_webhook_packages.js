// test_webhook_packages.js
const request = require('supertest');
const { app, pool } = require('./server');

// Dynamically import chai
let expect;
before(async () => {
  const chai = await import('chai');
  expect = chai.expect;
});

// Helper functions
async function clearPackages() {
  try {
    await pool.query('DELETE FROM packages');
  } catch (err) {
    console.error('Error clearing packages:', err);
    throw err;
  }
}

async function clearBookings() {
  try {
    await pool.query('DELETE FROM bookings');
  } catch (err) {
    console.error('Error clearing bookings:', err);
    throw err;
  }
}

async function clearUsers() {
  try {
    await pool.query('DELETE FROM users WHERE email LIKE \'%test%\'');
  } catch (err) {
    console.error('Error clearing test users:', err);
    throw err;
  }
}

async function createTestUser(email, name) {
  const insertQuery = `
    INSERT INTO users (email, full_name, password_hash, is_admin)
    VALUES ($1, $2, $3, false)
    RETURNING id;
  `;
  const values = [email, name, 'test_hash'];
  try {
    const res = await pool.query(insertQuery, values);
    return res.rows[0].id;
  } catch (err) {
    console.error('Error creating test user:', err);
    throw err;
  }
}

async function getPackagesByEmail(email) {
  try {
    const res = await pool.query('SELECT * FROM packages WHERE email = $1 ORDER BY date_of_purchase DESC', [email]);
    return res.rows;
  } catch (err) {
    console.error('Error getting packages:', err);
    throw err;
  }
}

describe('Stripe Webhook Package Creation', () => {
  const testEmail = 'test@example.com';
  const testStudentName = 'Test Student';
  const testProgram = 'Tennis Private Lesson';
  let testUserId;

  before(async () => {
    // Clean up test data
    await clearPackages();
    await clearBookings();
    await clearUsers();
    
    // Create test user
    testUserId = await createTestUser(testEmail, 'Test Parent');
  });

  after(async () => {
    // Clean up test data
    await clearPackages();
    await clearBookings();
    await clearUsers();
  });

  it('should create a package when webhook receives checkout.session.completed event', async () => {
    // Mock Stripe webhook event
    const mockWebhookEvent = {
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_webhook_package_creation',
          mode: 'payment',
          customer_details: {
            email: testEmail
          },
          amount_total: 5000, // $50.00 in cents
          metadata: {
            studentName: testStudentName,
            program: testProgram,
            coach: 'Test Coach',
            date: '2024-01-15',
            time: '10:00 AM',
            email: testEmail,
            phone: '555-1234',
            amount: '50.00',
            selectedStudentId: testUserId.toString(),
            actualStudentName: testStudentName,
            packageDescription: 'Private Tennis Lesson Package',
            packageDuration: '1',
            totalLessons: '1'
          }
        }
      }
    };

    // Send webhook request
    const response = await request(app)
      .post('/webhook')
      .set('stripe-signature', 'test_signature') // Mock signature
      .send(JSON.stringify(mockWebhookEvent));

    // Verify response
    expect(response.status).to.equal(200);

    // Wait a moment for async processing
    await new Promise(resolve => setTimeout(resolve, 1000));

    // Check that package was created
    const packages = await getPackagesByEmail(testEmail);
    expect(packages).to.have.length(1);
    
    const package = packages[0];
    expect(package.user_id).to.equal(testUserId);
    expect(package.full_name).to.equal(testStudentName);
    expect(package.program).to.equal(testProgram);
    expect(package.package).to.equal('Private Tennis Lesson Package');
    expect(package.email).to.equal(testEmail);
    expect(package.phone).to.equal('555-1234');
    expect(package.total_lessons).to.equal(1);
    expect(package.classes_remaining).to.equal(1);
    expect(package.stripe_payment_id).to.equal('cs_test_webhook_package_creation');
    expect(package.student_id).to.equal(null); // No linked student in this test
  });

  it('should not create duplicate packages for the same session', async () => {
    // Send the same webhook event again
    const mockWebhookEvent = {
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_webhook_package_creation',
          mode: 'payment',
          customer_details: {
            email: testEmail
          },
          amount_total: 5000,
          metadata: {
            studentName: testStudentName,
            program: testProgram,
            coach: 'Test Coach',
            date: '2024-01-15',
            time: '10:00 AM',
            email: testEmail,
            phone: '555-1234',
            amount: '50.00',
            selectedStudentId: testUserId.toString(),
            actualStudentName: testStudentName,
            packageDescription: 'Private Tennis Lesson Package',
            packageDuration: '1',
            totalLessons: '1'
          }
        }
      }
    };

    const response = await request(app)
      .post('/webhook')
      .set('stripe-signature', 'test_signature')
      .send(JSON.stringify(mockWebhookEvent));

    expect(response.status).to.equal(200);

    // Wait a moment for async processing
    await new Promise(resolve => setTimeout(resolve, 1000));

    // Check that no duplicate package was created
    const packages = await getPackagesByEmail(testEmail);
    expect(packages).to.have.length(1); // Should still be only 1 package
  });

  it('should skip package creation when required metadata is missing', async () => {
    // Mock webhook event with missing required metadata
    const mockWebhookEvent = {
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_missing_metadata',
          mode: 'payment',
          customer_details: {
            email: testEmail
          },
          amount_total: 5000,
          metadata: {
            // Missing studentName and program
            coach: 'Test Coach',
            date: '2024-01-15',
            time: '10:00 AM',
            email: testEmail
          }
        }
      }
    };

    const response = await request(app)
      .post('/webhook')
      .set('stripe-signature', 'test_signature')
      .send(JSON.stringify(mockWebhookEvent));

    expect(response.status).to.equal(200);

    // Wait a moment for async processing
    await new Promise(resolve => setTimeout(resolve, 1000));

    // Check that no new package was created
    const packages = await getPackagesByEmail(testEmail);
    expect(packages).to.have.length(1); // Should still be only 1 package from previous test
  });
});

console.log('Webhook package creation tests loaded. Run with: npm test test_webhook_packages.js'); 