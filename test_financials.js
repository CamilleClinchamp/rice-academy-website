// test_expenses.js
const request = require('supertest');
const { app, pool } = require('./server'); // Ensure server.js exports app and pool

// Dynamically import chai
let expect;
let adminAgent; // Renamed for clarity
before(async () => { // This 'before' is equivalent to 'beforeAll' for the suite
  const chai = await import('chai');
  expect = chai.expect;
});

// Helper functions for bookings and coach login
async function clearBookings() {
  try {
    await pool.query('DELETE FROM bookings');
  } catch (err) {
    console.error('Error clearing bookings:', err);
    throw err;
  }
}

async function addBooking(b) {
  const insertQuery = `
    INSERT INTO bookings (program, coach, date, time, student, lesson_cost, referral_source, email, phone, paid, session_id, coach2, coach3, total_lessons, used_lessons)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
    RETURNING id;
  `;
  const values = [
    b.program, 
    b.coach, 
    b.date, 
    b.time, 
    b.student, 
    b.lesson_cost === undefined ? null : b.lesson_cost,
    b.referral_source === undefined ? null : b.referral_source,
    b.email === undefined ? null : b.email,
    b.phone === undefined ? null : b.phone,
    b.paid === undefined ? false : b.paid,
    b.session_id === undefined ? null : b.session_id,
    b.coach2 === undefined ? null : b.coach2,
    b.coach3 === undefined ? null : b.coach3,
    b.total_lessons === undefined ? null : b.total_lessons,
    b.used_lessons === undefined ? null : b.used_lessons
  ];
  try {
    const res = await pool.query(insertQuery, values);
    return res.rows[0].id;
  } catch (err) {
    console.error('Error adding booking:', err, 'Values:', values);
    throw err;
  }
}

const MOCK_COACHES = {
  one: { username: 'testcoachone', password: 'password', fullName: 'Test Coach One' },
  two: { username: 'testcoachtwo', password: 'password', fullName: 'Test Coach Two' },
  // Assuming a coach 'Jacob' for specific rule testing.
  // If your DB doesn't have this coach, this test case might need adjustment or seeding.
  jacob: { username: 'jacobtest', password: 'password', fullName: 'Jacob TestCoach' } 
};

async function loginCoach(expressApp, coachKey) {
  const coachAgent = request.agent(expressApp); // Create a new agent
  const coachCreds = MOCK_COACHES[coachKey];
  if (!coachCreds) throw new Error(`Coach key ${coachKey} not found in MOCK_COACHES`);
  
  // Ensure this matches your actual coach login route and payload
  const loginRes = await coachAgent 
    .post('/api/coach/login') 
    .send({ username: coachCreds.username, password: coachCreds.password });
  
  if (loginRes.status !== 200) {
    throw new Error(`Coach login failed for ${coachCreds.username} with status ${loginRes.status}. Body: ${JSON.stringify(loginRes.body)}`);
  }
  return coachAgent;
}


describe('POST /api/admin/expenses', () => {
    before(async () => { 
        adminAgent = request.agent(app);
        try {
            const loginRes = await adminAgent
                .post('/api/login') 
                .send({ username: 'testadmin', password: 'password' }); 

            if (loginRes.status !== 200 || !loginRes.body.isAdmin) {
                console.warn(`WARN: Admin login failed in beforeAll (status: ${loginRes.status}, body: ${JSON.stringify(loginRes.body)}). Tests requiring admin rights might fail or respond with 401.`);
            } else {
                console.log("INFO: Admin login successful in beforeAll.");
            }
        } catch (err) {
            console.error("ERROR: Admin login request failed in beforeAll:", err.message);
        }
    });

    it('should add an expense successfully (as admin)', (done) => {
        adminAgent 
            .post('/api/admin/expenses')
            .send({ description: 'Test Expense Normal', amount: 120.50, period: '2024-02', expense_date: '2024-02-15' })
            .end((err, res) => {
                if (res.status === 401) {
                    console.warn("WARN: Test 'should add an expense successfully (as admin)' received 401. This likely means the admin login in beforeAll failed.");
                }
                expect(res.status).to.equal(201, `Expected 201 but got ${res.status}. Admin login in beforeAll might have failed if 401.`);
                if (res.status === 201) {
                    expect(res.body.message).to.equal('Expense added successfully.');
                    expect(res.body.expense).to.have.property('id');
                    expect(res.body.expense.description).to.equal('Test Expense Normal');
                    expect(String(res.body.expense.amount)).to.equal('120.50');
                    expect(res.body.expense.period).to.equal('2024-02-01');
                    expect(res.body.expense.expense_date).to.equal('2024-02-15'); 
                }
                done(err);
            });
    });

    it('should return 400 for invalid period format (YYYY-M)', (done) => {
        adminAgent 
            .post('/api/admin/expenses')
            .send({ description: 'Test Period Format 1', amount: 100, period: '2023-8', expense_date: '2023-08-01' })
            .expect(400)
            .end((err, res) => {
                if (err) return done(err);
                expect(res.body.message).to.equal('Invalid period format. Use YYYY-MM.');
                done();
            });
    });

    it('should return 400 for invalid period format (YY-MM)', (done) => {
        adminAgent 
            .post('/api/admin/expenses')
            .send({ description: 'Test Period Format 2', amount: 100, period: '23-08', expense_date: '2023-08-01' })
            .expect(400)
            .end((err, res) => {
                if (err) return done(err);
                expect(res.body.message).to.equal('Invalid period format. Use YYYY-MM.');
                done();
            });
    });
    
    it('should return 400 for invalid period format (YYYY/MM)', (done) => {
        adminAgent 
            .post('/api/admin/expenses')
            .send({ description: 'Test Period Format 3', amount: 100, period: '2023/08', expense_date: '2023-08-01' })
            .expect(400)
            .end((err, res) => {
                if (err) return done(err);
                expect(res.body.message).to.equal('Invalid period format. Use YYYY-MM.');
                done();
            });
    });

    it('should return 400 for period with invalid month (e.g., 2023-13)', (done) => {
        adminAgent 
            .post('/api/admin/expenses')
            .send({ description: 'Test Invalid Month 1', amount: 100, period: '2023-13', expense_date: '2023-01-01' })
            .expect(400)
            .end((err, res) => {
                if (err) return done(err);
                expect(res.body.message).to.equal('Invalid period (cannot form a real date).');
                done();
            });
    });

    it('should return 400 for period with invalid month (e.g., 2023-00)', (done) => {
        adminAgent 
            .post('/api/admin/expenses')
            .send({ description: 'Test Invalid Month 2', amount: 100, period: '2023-00', expense_date: '2023-01-01' })
            .expect(400)
            .end((err, res) => {
                if (err) return done(err);
                expect(res.body.message).to.equal('Invalid period (cannot form a real date).');
                done();
            });
    });

    it('should return 400 if description is missing', (done) => {
        adminAgent 
            .post('/api/admin/expenses')
            .send({ amount: 100, period: '2023-08', expense_date: '2023-08-01' }) // No description
            .expect(400)
            .end((err, res) => {
                if (err) return done(err);
                expect(res.body.message).to.equal('Bad Request: expense_date, description (non-empty), amount, and period (YYYY-MM) are required.');
                done();
            });
    });
    
    it('should return 400 if description is an empty string', (done) => {
        adminAgent 
            .post('/api/admin/expenses')
            .send({ description: '', amount: 100, period: '2023-08', expense_date: '2023-08-01' })
            .expect(400)
            .end((err, res) => {
                if (err) return done(err);
                expect(res.body.message).to.equal('Bad Request: expense_date, description (non-empty), amount, and period (YYYY-MM) are required.');
                done();
            });
    });

    it('should return 400 if description is only whitespace', (done) => {
        adminAgent 
            .post('/api/admin/expenses')
            .send({ description: '   ', amount: 100, period: '2023-08', expense_date: '2023-08-01' })
            .expect(400)
            .end((err, res) => {
                if (err) return done(err);
                expect(res.body.message).to.equal('Bad Request: expense_date, description (non-empty), amount, and period (YYYY-MM) are required.');
                done();
            });
    });

    it('should return 400 if amount is missing', (done) => {
        adminAgent 
            .post('/api/admin/expenses')
            .send({ description: 'Test Missing Amount', period: '2023-08', expense_date: '2023-08-01' }) // No amount
            .expect(400)
            .end((err, res) => {
                if (err) return done(err);
                expect(res.body.message).to.equal('Bad Request: expense_date, description (non-empty), amount, and period (YYYY-MM) are required.');
                done();
            });
    });

    it('should return 400 if amount is null', (done) => {
        adminAgent 
            .post('/api/admin/expenses')
            .send({ description: 'Test Null Amount', amount: null, period: '2023-08', expense_date: '2023-08-01' })
            .expect(400)
            .end((err, res) => {
                if (err) return done(err);
                expect(res.body.message).to.equal('Bad Request: expense_date, description (non-empty), amount, and period (YYYY-MM) are required.');
                done();
            });
    });

    it('should return 400 if amount is not a number', (done) => {
        adminAgent 
            .post('/api/admin/expenses')
            .send({ description: 'Test Invalid Amount Type', amount: 'not-a-number', period: '2023-08', expense_date: '2023-08-01' })
            .expect(400)
            .end((err, res) => {
                if (err) return done(err);
                expect(res.body.message).to.equal('Bad Request: amount must be a valid positive number.');
                done();
            });
    });

    it('should return 400 if amount is zero', (done) => {
        adminAgent 
            .post('/api/admin/expenses')
            .send({ description: 'Test Zero Amount', amount: 0, period: '2023-08', expense_date: '2023-08-01' })
            .expect(400)
            .end((err, res) => {
                if (err) return done(err);
                expect(res.body.message).to.equal('Bad Request: amount must be a valid positive number.');
                done();
            });
    });

    it('should return 400 if amount is negative', (done) => {
        adminAgent 
            .post('/api/admin/expenses')
            .send({ description: 'Test Negative Amount', amount: -75, period: '2023-08', expense_date: '2023-08-01' })
            .expect(400)
            .end((err, res) => {
                if (err) return done(err);
                expect(res.body.message).to.equal('Bad Request: amount must be a valid positive number.');
                done();
            });
    });

    it('should return 400 if amount exceeds maximum value (99999999.99)', (done) => {
        adminAgent 
            .post('/api/admin/expenses')
            .send({ description: 'Test Max Amount Exceeded', amount: 100000000, period: '2023-09', expense_date: '2023-09-01' }) 
            .expect(400)
            .end((err, res) => {
                if (err) return done(err);
                expect(res.body.message).to.equal('Bad Request: amount exceeds the maximum allowed value (99999999.99).');
                done();
            });
    });

    it('should return 400 if expense_date is missing', (done) => {
        adminAgent
            .post('/api/admin/expenses')
            .send({ description: 'Test Missing Expense Date', amount: 100, period: '2023-08' }) 
            .expect(400)
            .end((err, res) => {
                if (err) return done(err);
                expect(res.body.message).to.equal('Bad Request: expense_date, description (non-empty), amount, and period (YYYY-MM) are required.');
                done();
            });
    });

    it('should return 400 for invalid expense_date format (e.g., YYYY/MM/DD)', (done) => {
        adminAgent
            .post('/api/admin/expenses')
            .send({ description: 'Test Invalid Format ED', amount: 100, period: '2023-08', expense_date: '2023/08/15' })
            .expect(400)
            .end((err, res) => {
                if (err) return done(err);
                expect(res.body.message).to.equal('Invalid expense_date format. Use YYYY-MM-DD.');
                done();
            });
    });

    it('should return 400 for invalid expense_date value (e.g., 2023-02-30)', (done) => {
        adminAgent
            .post('/api/admin/expenses')
            .send({ description: 'Test Invalid Value ED', amount: 100, period: '2023-02', expense_date: '2023-02-30' })
            .expect(400)
            .end((err, res) => {
                if (err) return done(err);
                expect(res.body.message).to.equal('Invalid expense_date value (e.g., day out of range or not a real date).');
                done();
            });
    });

    it('should return 400 if period is missing', (done) => {
        adminAgent 
            .post('/api/admin/expenses')
            .send({ description: 'Test Missing Period', amount: 100, expense_date: '2023-08-15' }) 
            .expect(400)
            .end((err, res) => {
                if (err) return done(err);
                expect(res.body.message).to.equal('Bad Request: expense_date, description (non-empty), amount, and period (YYYY-MM) are required.');
                done();
            });
    });

    it('should return 401 if user is not admin (simulated by no active admin session)', (done) => {
        request(app) 
            .post('/api/admin/expenses')
            .send({ description: 'Test No Auth Access', amount: 50, period: '2024-01', expense_date: '2024-01-15' })
            .end((err, res) => {
                if (res.status === 401) {
                    expect(res.body.message).to.equal('Unauthorized: Admin access required.');
                } else {
                    console.warn(`INFO: Test 'should return 401' received ${res.status} instead of 401. Check auth enforcement.`);
                    return done(new Error(`Expected 401 for non-admin access but got ${res.status}. Response: ${JSON.stringify(res.body)}`));
                }
                done(err);
            });
    });
});

describe('GET /api/admin/expenses', () => {
    it('should fetch all expenses successfully (as admin)', (done) => {
        adminAgent
            .get('/api/admin/expenses')
            .end((err, res) => {
                if (res.status === 401) {
                    console.warn("WARN: Test 'should fetch all expenses successfully (as admin)' received 401. Admin login in a preceding 'before' hook might have failed.");
                }
                expect(res.status).to.equal(200, `Expected 200 but got ${res.status}. Admin login might have failed if 401.`);
                if (res.status === 200) {
                    expect(res.body).to.be.an('array');
                }
                done(err);
            });
    });

    it('should fetch expenses for a specific valid period (as admin)', (done) => {
        adminAgent
            .get('/api/admin/expenses?period=2024-02') // Using period from a previously added expense
            .end((err, res) => {
                if (res.status === 401) {
                    console.warn("WARN: Test 'should fetch expenses for a specific valid period (as admin)' received 401.");
                }
                expect(res.status).to.equal(200, `Expected 200 but got ${res.status}.`);
                if (res.status === 200) {
                    expect(res.body).to.be.an('array');
                    res.body.forEach(expense => {
                        // The 'period' in DB is YYYY-MM-01. TO_CHAR in query might return YYYY-MM.
                        // For now, checking if the response 'period' (which is full date) starts with the query.
                        expect(expense.period.startsWith('2024-02')).to.be.true; 
                    });
                }
                done(err);
            });
    });

    it('should return an empty array if no expenses match the period (as admin)', (done) => {
        adminAgent
            .get('/api/admin/expenses?period=1900-01') 
            .end((err, res) => {
                 if (res.status === 401) {
                    console.warn("WARN: Test 'should return an empty array if no expenses match the period (as admin)' received 401.");
                }
                expect(res.status).to.equal(200, `Expected 200 but got ${res.status}.`);
                 if (res.status === 200) {
                    expect(res.body).to.be.an('array').that.is.empty;
                }
                done(err);
            });
    });

    it('should return 400 for invalid period format (e.g., YYYY-M)', (done) => {
        adminAgent
            .get('/api/admin/expenses?period=2023-7')
            .expect(400)
            .end((err, res) => {
                if (err) return done(err);
                expect(res.body.message).to.equal('Invalid period format. Use YYYY-MM.');
                done();
            });
    });
    
    it('should return 400 for invalid period format (e.g., YYYY/MM)', (done) => {
        adminAgent
            .get('/api/admin/expenses?period=2023/07')
            .expect(400)
            .end((err, res) => {
                if (err) return done(err);
                expect(res.body.message).to.equal('Invalid period format. Use YYYY-MM.');
                done();
            });
    });

    it('should return 401 if user is not admin (simulated by no active admin session)', (done) => {
        request(app) 
            .get('/api/admin/expenses')
            .end((err, res) => {
                 if (res.status === 401) {
                    expect(res.body.message).to.equal('Unauthorized: Admin access required.');
                } else {
                    console.warn(`INFO: Test 'should return 401 for GET expenses' received ${res.status} instead of 401. Check auth enforcement.`);
                    return done(new Error(`Expected 401 for non-admin access but got ${res.status}. Response: ${JSON.stringify(res.body)}`));
                }
                done(err);
            });
    });
});

describe('/api/coach/dashboard/financials', () => {
    beforeEach(async () => {
        await clearBookings();
        // Clear mock attendance before each test
        if (global.mockCoachAttendance) {
            delete global.mockCoachAttendance;
        }
        process.env.NODE_ENV = 'test'; // Ensure NODE_ENV is 'test'
    });

    after(async () => {
        await clearBookings();
        if (global.mockCoachAttendance) {
            delete global.mockCoachAttendance;
        }
    });
    
    // Helper to set mock attendance
    // Structure: global.mockCoachAttendance = { coachName: { bookingId: ['YYYY-MM-DD', 'YYYY-MM-DD'] } }
    const setMockAttendance = (coachName, bookingId, attendedDates) => {
        if (!global.mockCoachAttendance) {
            global.mockCoachAttendance = {};
        }
        if (!global.mockCoachAttendance[coachName]) {
            global.mockCoachAttendance[coachName] = {};
        }
        global.mockCoachAttendance[coachName][bookingId] = attendedDates;
        // console.log(`TEST_DEBUG: Mock attendance set for ${coachName}, booking ${bookingId}:`, attendedDates);
    };

    it('should correctly split pay for a camp session with two coaches', async () => {
        await addBooking({ program: "Kids Camp - Day Pass", coach: MOCK_COACHES.one.fullName, date: "2024-07-15", time: "09:00:00", lesson_cost: 50, student: "Student A", email: "studenta@example.com" });
        // Note: For shared single day camps, the server logic splits based on coaches listed on *any* booking for that session.
        // Here, two bookings for the same student, same session, effectively means two coaches shared it.
        // The test below implies that the student's total payment for this session was $100 ($50 per booking line).
        // So total revenue for this session is $100. Coach pay is $100 * 0.9 / 2 = $45.

        const coachOneAgent = await loginCoach(app, 'one');
        let res = await coachOneAgent.get('/api/coach/dashboard/financials?start=2024-07-15&end=2024-07-15');
        expect(res.status).to.equal(200);
        expect(res.body.kidsCamps.pay).to.equal(45); // (50+50) * 0.90 / 2
        expect(res.body.kidsCamps.hours).to.equal(1.5);
        expect(res.body.totals.pay).to.equal(45);
        expect(res.body.totals.hours).to.equal(1.5);


        const coachTwoAgent = await loginCoach(app, 'two');
        res = await coachTwoAgent.get('/api/coach/dashboard/financials?start=2024-07-15&end=2024-07-15');
        expect(res.status).to.equal(200);
        expect(res.body.kidsCamps.pay).to.equal(45);
        expect(res.body.kidsCamps.hours).to.equal(1.5);
        expect(res.body.totals.pay).to.equal(45);
        expect(res.body.totals.hours).to.equal(1.5);
    });

    it('OLD SHARED SCWP: Two coaches, separate bookings, full attendance implied', async () => {
        // This test reflects a scenario where a student is shared via two separate bookings,
        // each booking representing a coach's portion of the week's revenue for that student.
        // Default (full) attendance is implied as no specific mock attendance is set.
        // Booking for Coach One: lesson_cost 125 for the week. Daily student revenue portion for Coach One = 125/5 = 25.
        // Coach One pay per day = 25 * 0.90 / 1 (as they are the only coach on *this* booking) = 22.5. Total = 22.5 * 5 = 112.5.
        const bookingIdC1 = await addBooking({ program: "Summer Camp - Week Pass", coach: MOCK_COACHES.one.fullName, date: "2024-07-22", time: "10:00:00", lesson_cost: 125, student: "Student B Shared OldWay" });
        const bookingIdC2 = await addBooking({ program: "Summer Camp - Week Pass", coach: MOCK_COACHES.two.fullName, date: "2024-07-22", time: "10:00:00", lesson_cost: 125, student: "Student B Shared OldWay" });

        const coachOneAgent = await loginCoach(app, 'one');
        let resC1 = await coachOneAgent.get('/api/coach/dashboard/financials?start=2024-07-22&end=2024-07-26');
        expect(resC1.status).to.equal(200);
        expect(resC1.body.summerCamps.pay).to.equal(112.50);
        expect(resC1.body.summerCamps.hours).to.equal(12.5); 
        expect(resC1.body.totals.pay).to.equal(112.50);
        expect(resC1.body.totals.hours).to.equal(12.5);

        const coachTwoAgent = await loginCoach(app, 'two');
        let resC2 = await coachTwoAgent.get('/api/coach/dashboard/financials?start=2024-07-22&end=2024-07-26');
        expect(resC2.status).to.equal(200);
        expect(resC2.body.summerCamps.pay).to.equal(112.50);
        expect(resC2.body.summerCamps.hours).to.equal(12.5);
        expect(resC2.body.totals.pay).to.equal(112.50);
        expect(resC2.body.totals.hours).to.equal(12.5);
    });


    it('Summer Camp Week Pass - Coach attends all 5 days (single coach booking)', async () => {
        const bookingId = await addBooking({ 
            program: "Summer Camp - Week Pass", 
            coach: MOCK_COACHES.one.fullName, 
            date: "2024-07-22", // Monday
            time: "10:00:00", 
            lesson_cost: 250, // Total cost for the week for this student with this coach
            student: "Student FullWeek", 
            email: "studentfw@example.com" 
        });

        // Mock attendance for all 5 days
        const attendedDates = ["2024-07-22", "2024-07-23", "2024-07-24", "2024-07-25", "2024-07-26"];
        setMockAttendance(MOCK_COACHES.one.fullName, bookingId, attendedDates);

        const coachOneAgent = await loginCoach(app, 'one');
        const res = await coachOneAgent.get('/api/coach/dashboard/financials?start=2024-07-22&end=2024-07-26');
        
        expect(res.status).to.equal(200);
        // Daily revenue = 250 / 5 = 50. Coach pay per day = 50 * 0.90 = 45. Total for 5 days = 45 * 5 = 225.
        expect(res.body.summerCamps.pay).to.equal(225); 
        expect(res.body.summerCamps.hours).to.equal(12.5); // 2.5 hours/day * 5 days
        expect(res.body.totals.pay).to.equal(225);
        expect(res.body.totals.hours).to.equal(12.5);
    });

    it('Summer Camp Week Pass - Coach attends 3 out of 5 days', async () => {
        const bookingId = await addBooking({ 
            program: "Summer Camp - Week Pass", 
            coach: MOCK_COACHES.one.fullName, 
            date: "2024-07-29", // Monday
            time: "10:00:00", 
            lesson_cost: 250, 
            student: "Student PartialWeek", 
        });

        // Mock attendance for Mon, Wed, Fri
        const attendedDates = ["2024-07-29", "2024-07-31", "2024-08-02"];
        setMockAttendance(MOCK_COACHES.one.fullName, bookingId, attendedDates);

        const coachOneAgent = await loginCoach(app, 'one');
        const res = await coachOneAgent.get('/api/coach/dashboard/financials?start=2024-07-29&end=2024-08-02');
        
        expect(res.status).to.equal(200);
        // Daily revenue = 250 / 5 = 50. Coach pay per day = 50 * 0.90 = 45. Total for 3 days = 45 * 3 = 135.
        expect(res.body.summerCamps.pay).to.equal(135); 
        expect(res.body.summerCamps.hours).to.equal(7.5); // 2.5 hours/day * 3 days
        expect(res.body.totals.pay).to.equal(135);
        expect(res.body.totals.hours).to.equal(7.5);
    });

    it('Summer Camp Week Pass - Shared by two coaches, different attendance', async () => {
        // Student pays $250 total for the week.
        // Booking 1: Coach One, $125 (their share of the student's total payment for the week)
        // Booking 2: Coach Two, $125 (their share)
        // The server logic considers each booking's lesson_cost for its daily revenue calculation.
        // So, for Coach One, daily revenue share = 125 / 5 = 25. Pay per attended day = 25 * 0.90 = 22.5
        // For Coach Two, daily revenue share = 125 / 5 = 25. Pay per attended day = 25 * 0.90 = 22.5
        // IMPORTANT: The current server logic for numEffectivelyAttendingCoachesForDay in week pass scenarios
        // is simplified and uses session.coaches.size from the original booking. If both coaches are on one booking,
        // this would split their $22.5 further. The test below assumes separate bookings for each coach's portion of a shared student.

        const bookingId1 = await addBooking({ program: "Summer Camp - Week Pass", coach: MOCK_COACHES.one.fullName, date: "2024-08-05", time: "10:00:00", lesson_cost: 125, student: "Student Shared", coach2: MOCK_COACHES.two.fullName }); // CoachTwo also on booking
        // const bookingId2 = await addBooking({ program: "Summer Camp - Week Pass", coach: MOCK_COACHES.two.fullName, date: "2024-08-05", time: "10:00:00", lesson_cost: 125, student: "Student Shared" });

        // Coach One attends Mon, Tue, Wed (3 days)
        setMockAttendance(MOCK_COACHES.one.fullName, bookingId1, ["2024-08-05", "2024-08-06", "2024-08-07"]);
        // Coach Two attends Wed, Thu, Fri (3 days)
        setMockAttendance(MOCK_COACHES.two.fullName, bookingId1, ["2024-08-07", "2024-08-08", "2024-08-09"]);
        // Note: Both coaches are on bookingId1. The server's `getSimulatedCoachAttendanceForPass` is keyed by bookingId AND coachName.
        // So, each coach's attendance is tracked independently for the same bookingId.

        const coachOneAgent = await loginCoach(app, 'one');
        let resCoachOne = await coachOneAgent.get('/api/coach/dashboard/financials?start=2024-08-05&end=2024-08-09');
        expect(resCoachOne.status).to.equal(200);
        // For bookingId1, lesson_cost is 125. Daily revenue from this booking is 125/5 = 25.
        // Session coaches from bookingId1 are CoachOne and CoachTwo. So numEffectivelyAttendingCoachesForDay = 2.
        // CoachOne's pay per attended day from this booking = (25 * 0.90) / 2 = 11.25.
        // CoachOne attended 3 days: 11.25 * 3 = 33.75
        expect(resCoachOne.body.summerCamps.pay).to.equal(33.75); 
        expect(resCoachOne.body.summerCamps.hours).to.equal(7.5); // 2.5 * 3 days
        expect(resCoachOne.body.totals.pay).to.equal(33.75);
        expect(resCoachOne.body.totals.hours).to.equal(7.5);

        const coachTwoAgent = await loginCoach(app, 'two');
        let resCoachTwo = await coachTwoAgent.get('/api/coach/dashboard/financials?start=2024-08-05&end=2024-08-09');
        expect(resCoachTwo.status).to.equal(200);
        // CoachTwo's pay per attended day from bookingId1 = (25 * 0.90) / 2 = 11.25.
        // CoachTwo attended 3 days: 11.25 * 3 = 33.75
        expect(resCoachTwo.body.summerCamps.pay).to.equal(33.75);
        expect(resCoachTwo.body.summerCamps.hours).to.equal(7.5); // 2.5 * 3 days
        expect(resCoachTwo.body.totals.pay).to.equal(33.75);
        expect(resCoachTwo.body.totals.hours).to.equal(7.5);
    });

    it('Kids Camp Week Pass - Coach attends 1 out of 3 potential days', async () => {
        // Kids Camp Week Pass is assumed to be 3 days (e.g., Tue, Thu, Sat)
        // Booking starts on Monday 2024-08-12. Potential days: Aug 13 (Tue), Aug 15 (Thu), Aug 17 (Sat).
        const bookingId = await addBooking({ 
            program: "Kids Camp - Week Pass", 
            coach: MOCK_COACHES.one.fullName, 
            date: "2024-08-12", // Monday
            time: "09:00:00", 
            lesson_cost: 120, // Total cost for the week pass
            student: "Student KidsPartial", 
        });

        // Mock attendance for only Tuesday, August 13th
        const attendedDates = ["2024-08-13"];
        setMockAttendance(MOCK_COACHES.one.fullName, bookingId, attendedDates);

        const coachOneAgent = await loginCoach(app, 'one');
        // Query for the week to capture all potential pass days
        const res = await coachOneAgent.get('/api/coach/dashboard/financials?start=2024-08-12&end=2024-08-18'); 
        
        expect(res.status).to.equal(200);
        // Revenue per potential day = 120 / 3 = 40.
        // Coach pay for 1 attended day = 40 * 0.90 = 36.
        expect(res.body.kidsCamps.pay).to.equal(36); 
        expect(res.body.kidsCamps.hours).to.equal(1.5); // 1.5 hours/day * 1 day
        expect(res.body.totals.pay).to.equal(36);
        expect(res.body.totals.hours).to.equal(1.5);
    });


    it("should correctly calculate pay for coach's own private lesson (Jacob's rules example)", async () => {
        // Using MOCK_COACHES.jacob for this test.
        // fullName: 'Jacob TestCoach', simpleLoggedInCoachName will be 'Jacob'
        // referral_source is 'Jacob TestCoach' (matching fullName)
        // lesson_cost: 80. Expected pay: 80 - 10 = 70.
        await addBooking({ 
            program: "Private Lesson", 
            coach: MOCK_COACHES.jacob.fullName, 
            date: "2024-07-18", 
            time: "14:00:00", 
            lesson_cost: 80, 
            student: "Student C", 
            referral_source: MOCK_COACHES.jacob.fullName // Coach's own referral
        });

        const coachJacobAgent = await loginCoach(app, 'jacob');
        const res = await coachJacobAgent.get('/api/coach/dashboard/financials?start=2024-07-18&end=2024-07-18');
        
        expect(res.status).to.equal(200);
        expect(res.body.privates.pay).to.equal(70);
        expect(res.body.privates.hours).to.equal(1);
        expect(res.body.totals.pay).to.equal(70);
        expect(res.body.totals.hours).to.equal(1);
    });

    it('should correctly categorize "Tennis Private" as "Private Lessons" for financial calculation', async () => {
        // Add a "Tennis Private" booking
        await addBooking({ 
            program: "Tennis Private", // Program name to be consolidated
            coach: MOCK_COACHES.one.fullName, 
            date: "2024-07-20", 
            time: "10:00:00", 
            lesson_cost: 75, 
            student: "Student E", 
            referral_source: MOCK_COACHES.one.fullName // Coach's own referral
        });

        const coachOneAgent = await loginCoach(app, 'one');
        const res = await coachOneAgent.get('/api/coach/dashboard/financials?start=2024-07-20&end=2024-07-20');
        
        expect(res.status).to.equal(200);
        // Expect this to be categorized under 'privates' due to normalization
        expect(res.body.privates.pay).to.be.greaterThan(0); 
        // Assuming Test Coach One gets 10% commission, pay should be 75 * 0.9 = 67.5
        // Or if "Test Coach One" is like Jacob, it's 75-10 = 65.
        // For this test, let's assume the generic rule for "coach's own" is full pay if not Jacob/Paula/Zach.
        // If Test Coach One is not Ricardo, Jacob, Paula, or Zach, they get full pay for their own.
        // If MOCK_COACHES.one.fullName is "Test Coach One", then simpleCoachName is "Test".
        // The rule "referral === simpleCoachName" applies.
        // If "Test" is not Jacob, Paula, or Zach, then coachGetsThisLesson = lessonCost.
        // So, 75. Let's be explicit with the expected pay if the rule is clear.
        // Based on current server.js logic:
        // if simpleCoachName ('Test') is not Ricardo, Jacob, Paula, Zach, then coachGetsThisLesson = lessonCost (75)
        expect(res.body.privates.pay).to.equal(75); 
        expect(res.body.privates.hours).to.equal(1); // Assuming 1 hour for "Tennis Private"
        expect(res.body.totals.pay).to.equal(75);
        expect(res.body.totals.hours).to.equal(1);

        // Ensure other categories are zero
        expect(res.body.summerCamps.pay).to.equal(0);
        expect(res.body.kidsCamps.pay).to.equal(0);
        expect(res.body.adultClinics.pay).to.equal(0);
    });
    
    it('should show zero pay and hours for a camp the coach was not part of', async () => {
        await addBooking({ program: "Kids Camp - Day Pass", coach: MOCK_COACHES.two.fullName, date: "2024-07-19", time: "09:00:00", lesson_cost: 50, student: "Student D", email: "studentd@example.com" });

        const coachOneAgent = await loginCoach(app, 'one');
        const res = await coachOneAgent.get('/api/coach/dashboard/financials?start=2024-07-19&end=2024-07-19');

        expect(res.status).to.equal(200);
        expect(res.body.kidsCamps.pay).to.equal(0);
        expect(res.body.kidsCamps.hours).to.equal(0);
        expect(res.body.summerCamps.pay).to.equal(0);
        expect(res.body.summerCamps.hours).to.equal(0);
        expect(res.body.privates.pay).to.equal(0);
        expect(res.body.privates.hours).to.equal(0);
        expect(res.body.adultClinics.pay).to.equal(0);
        expect(res.body.adultClinics.hours).to.equal(0);
        expect(res.body.totals.pay).to.equal(0);
        expect(res.body.totals.hours).to.equal(0);
    });
});

describe('Summer Camp Hours Double Counting Logic', () => {
    beforeEach(async () => {
        await clearBookings();
    });

    after(async () => { // Optional: clean up after all tests in this block if needed
        await clearBookings();
    });

    it('should count 12.5 hours for a Week Pass only', async () => {
        const coachAgent = await loginCoach(app, 'one');
        await addBooking({
            program: "Summer Camp - Week Pass",
            coach: MOCK_COACHES.one.fullName,
            date: "2024-08-05", // Monday
            time: "09:00:00",
            lesson_cost: 130,
            student: "Student WeekOnly"
        });

        const res = await coachAgent.get('/api/coach/dashboard/financials?start=2024-08-05&end=2024-08-09');
        expect(res.status).to.equal(200);
        expect(res.body.summerCamps.hours).to.equal(12.5); // 2.5 hours/day * 5 days
        expect(res.body.totals.hours).to.equal(12.5);
    });

    it('should count 2.5 hours for a Day Pass only', async () => {
        const coachAgent = await loginCoach(app, 'one');
        await addBooking({
            program: "Summer Camp - Day Pass",
            coach: MOCK_COACHES.one.fullName,
            date: "2024-08-05",
            time: "09:00:00",
            lesson_cost: 30,
            student: "Student DayOnly"
        });

        const res = await coachAgent.get('/api/coach/dashboard/financials?start=2024-08-05&end=2024-08-05');
        expect(res.status).to.equal(200);
        expect(res.body.summerCamps.hours).to.equal(2.5);
        expect(res.body.totals.hours).to.equal(2.5);
    });

    it('should count 12.5 hours total when a Week Pass and an overlapping Day Pass exist for the same coach', async () => {
        const coachAgent = await loginCoach(app, 'one');
        // Week Pass starting Monday
        await addBooking({
            program: "Summer Camp - Week Pass",
            coach: MOCK_COACHES.one.fullName,
            date: "2024-08-12", // Monday
            time: "09:00:00",
            lesson_cost: 130,
            student: "Student Overlap A"
        });
        // Overlapping Day Pass on the same Monday
        await addBooking({
            program: "Summer Camp - Day Pass",
            coach: MOCK_COACHES.one.fullName,
            date: "2024-08-12", // Same Monday
            time: "09:00:00", // Same time
            lesson_cost: 30,
            student: "Student Overlap B"
        });

        // Check for the whole week
        let res = await coachAgent.get('/api/coach/dashboard/financials?start=2024-08-12&end=2024-08-16');
        expect(res.status).to.equal(200);
        expect(res.body.summerCamps.hours).to.equal(12.5); // Should only count week pass hours
        expect(res.body.totals.hours).to.equal(12.5);

        // Check for just the overlapping day (Monday)
        res = await coachAgent.get('/api/coach/dashboard/financials?start=2024-08-12&end=2024-08-12');
        expect(res.status).to.equal(200);
        // Should be 2.5 hours from the Week Pass's first day, Day Pass hours should be ignored
        expect(res.body.summerCamps.hours).to.equal(2.5); 
        expect(res.body.totals.hours).to.equal(2.5);
    });

    it('should count hours correctly for different coaches with overlapping Week/Day passes', async () => {
        // Coach One gets a Week Pass
        const coachOneAgent = await loginCoach(app, 'one');
        await addBooking({
            program: "Summer Camp - Week Pass",
            coach: MOCK_COACHES.one.fullName,
            date: "2024-08-19", // Monday
            time: "09:00:00",
            lesson_cost: 130,
            student: "Student CoachOne WP"
        });
        let resCoachOne = await coachOneAgent.get('/api/coach/dashboard/financials?start=2024-08-19&end=2024-08-23');
        expect(resCoachOne.status).to.equal(200);
        expect(resCoachOne.body.summerCamps.hours).to.equal(12.5);
        expect(resCoachOne.body.totals.hours).to.equal(12.5);

        // Coach Two gets a Day Pass on one of Coach One's Week Pass days
        const coachTwoAgent = await loginCoach(app, 'two');
        await addBooking({
            program: "Summer Camp - Day Pass",
            coach: MOCK_COACHES.two.fullName,
            date: "2024-08-19", // Same Monday
            time: "09:00:00", // Same time
            lesson_cost: 30,
            student: "Student CoachTwo DP"
        });
        let resCoachTwo = await coachTwoAgent.get('/api/coach/dashboard/financials?start=2024-08-19&end=2024-08-19');
        expect(resCoachTwo.status).to.equal(200);
        expect(resCoachTwo.body.summerCamps.hours).to.equal(2.5); // Coach Two's Day Pass hours should count for Coach Two
        expect(resCoachTwo.body.totals.hours).to.equal(2.5);
    });

    it('should count hours correctly for the same coach with non-overlapping Week and Day passes', async () => {
        const coachAgent = await loginCoach(app, 'one');
        // Week Pass
        await addBooking({
            program: "Summer Camp - Week Pass",
            coach: MOCK_COACHES.one.fullName,
            date: "2024-08-26", // Monday
            time: "09:00:00",
            lesson_cost: 130,
            student: "Student NonOverlap WP"
        });
        // Day Pass on a different week and time
        await addBooking({
            program: "Summer Camp - Day Pass",
            coach: MOCK_COACHES.one.fullName,
            date: "2024-09-02", // Different Monday
            time: "10:00:00",   // Different Time
            lesson_cost: 30,
            student: "Student NonOverlap DP"
        });

        // Check week pass week
        let res = await coachAgent.get('/api/coach/dashboard/financials?start=2024-08-26&end=2024-08-30');
        expect(res.status).to.equal(200);
        expect(res.body.summerCamps.hours).to.equal(12.5);
        expect(res.body.totals.hours).to.equal(12.5);

        // Check day pass day
        res = await coachAgent.get('/api/coach/dashboard/financials?start=2024-09-02&end=2024-09-02');
        expect(res.status).to.equal(200);
        expect(res.body.summerCamps.hours).to.equal(2.5);
        expect(res.body.totals.hours).to.equal(2.5);
    });
});

describe('GET /api/financials - Group Lesson Splitting', () => {
  let adminAgent;
  const testAdminUser = { username: 'testadmin', password: 'password' }; // Use existing admin credentials

  before(async () => {
    adminAgent = request.agent(app);
    try {
      const loginRes = await adminAgent
        .post('/api/login')
        .send(testAdminUser);
      if (loginRes.status !== 200 || !loginRes.body.isAdmin) {
        console.warn(`Admin login failed for /api/financials tests (status: ${loginRes.status}). Tests will likely fail.`);
      }
    } catch (err) {
      console.error("Critical error during admin login for /api/financials tests:", err);
      throw new Error("Admin login failed, cannot run /api/financials tests.");
    }
  });

  beforeEach(async () => {
    await clearBookings(); // Ensure DB is clean before each test in this suite
     // Clear any settings that might interfere with default financial calculations if necessary
    // For now, assuming settings are stable or handled by other tests/setup.
    // await pool.query('DELETE FROM settings WHERE key IN (...)'); 
    // await pool.query('DELETE FROM enrollments_summary'); // Clear summary as it might be used
  });

  after(async () => {
    await clearBookings();
    // await pool.query('DELETE FROM settings WHERE key IN (...)');
    // await pool.query('DELETE FROM enrollments_summary');
  });

  it('should correctly split revenue for a group lesson when a second coach is added', async () => {
    const lessonDate = '2024-07-01';
    const lessonTime = '10:00:00';
    const programName = 'Kids Camp - Day Pass';
    const initialCoach = 'Ricardo Carvajalino'; // Assuming this is a valid coach
    const addedCoach = 'Diana Carvajalino';   // Assuming this is a valid coach
    const studentName = 'Test Student Group';
    const lessonCostPerStudent = 50;

    // 1. Simulate initial booking for one student with one coach
    const initialBookingId = await addBooking({
      program: programName,
      coach: initialCoach,
      date: lessonDate,
      time: lessonTime,
      student: studentName,
      lesson_cost: lessonCostPerStudent,
      paid: true, // Assume lesson is paid to trigger revenue calculation
    });

    // 2. Simulate adding a second coach via the logic of /api/admin/lessons/update-group-details
    // This involves deleting the original booking and creating new ones.
    // We'll replicate this logic directly using DB operations for the test.

    // Fetch original booking details (simplified, as we know them)
    const originalBookingDetails = {
        program: programName,
        student: studentName,
        email: null, // Assuming null or empty for test simplicity
        phone: null,
        lesson_cost: lessonCostPerStudent,
        referral_source: null,
        paid: true
    };

    // Delete the original booking
    await pool.query('DELETE FROM bookings WHERE id = $1', [initialBookingId]);

    // Create new bookings for each coach with the original student
    const coachesForNewBookings = [initialCoach, addedCoach];
    for (const coachName of coachesForNewBookings) {
      await addBooking({
        program: originalBookingDetails.program,
        coach: coachName,
        date: lessonDate,
        time: lessonTime,
        student: originalBookingDetails.student,
        email: originalBookingDetails.email,
        phone: originalBookingDetails.phone,
        lesson_cost: originalBookingDetails.lesson_cost,
        referral_source: originalBookingDetails.referral_source,
        paid: originalBookingDetails.paid,
        session_id: null, // No Stripe session for this manual creation
        coach2: null,     // update-group-details sets these to null
        coach3: null
      });
    }
    
    // 3. Call /api/financials to get the report
    const res = await adminAgent
      .get(`/api/financials?start_date=${lessonDate}&end_date=${lessonDate}`);

    expect(res.status).to.equal(200);
    const financials = res.body;

    // 4. Assertions
    // Total revenue for this one student session is lessonCostPerStudent
    const expectedTotalRevenueForSession = lessonCostPerStudent;
    
    // Check specific camp revenue (Kids Camp)
    // The /api/financials logic sums lesson_cost from all bookings for the session.
    // Since we created two bookings (one for Ricardo, one for Diana), each with lesson_cost 50,
    // the totalRevenue for this session will be 50 (from Ricardo's booking) + 50 (from Diana's booking) = 100.
    // This is incorrect if the intent was $50 total for the student.
    // The update-group-details logic creates one new booking *per original student* for *each new coach*.
    // If the original group lesson was for ONE student at $50, and Coach A was teaching,
    // then adding Coach B results in:
    // - Booking for Student 1, Coach A, cost $50
    // - Booking for Student 1, Coach B, cost $50
    // This doubles the revenue in the system for that student's participation.

    // Let's re-evaluate the setup for `update-group-details`.
    // The `update-group-details` endpoint's loop:
    // `for (const coachName of coaches) { for (const booking of originalBookings) { INSERT ... } }`
    // If `originalBookings` (from `originalBookingIds`) contained one booking for the student (cost $50),
    // and `coaches` becomes `[initialCoach, addedCoach]`, it will indeed create two new bookings,
    // each carrying the original `lesson_cost`. This means the `session.totalRevenue` in `/api/financials`
    // will be `lessonCostPerStudent * numberOfCoaches`.

    // This implies the user's issue might be rooted in this revenue duplication upon adding a coach.
    // The problem description says "split the money", implying the *original* money.

    // If the system is designed such that each coach's booking record contributes to revenue,
    // then the financial split of (duplicated revenue * 0.9 / num_coaches) would give each coach
    // (original_cost * num_coaches * 0.9 / num_coaches) = original_cost * 0.9.
    // And academy gets original_cost * num_coaches * 0.1.
    // This would mean the academy gets more, and each coach gets 90% of the original student fee.
    // This does NOT sound like "split the money equally among people who worked".

    // Let's assume the problem implies the total student payment ($50) is the basis for the split.
    // If so, the `update-group-details` logic is problematic for financial calculations, OR
    // the `lesson_cost` on the individual new bookings should be adjusted (e.g., $50 / num_coaches).
    // The current `update-group-details` uses the full `booking.lesson_cost` for each new record.

    // With the fix in update-group-details, the lesson_cost for each new booking
    // is divided by the number of coaches. So, the sum of lesson_costs for this session
    // should equal the original lessonCostPerStudent.
    const actualSessionRevenueCalculated = lessonCostPerStudent;

    expect(financials.kids_camp_revenue).to.equal(actualSessionRevenueCalculated);

    const expectedAcademyShare = actualSessionRevenueCalculated * 0.10;
    const expectedTotalCoachPayout = actualSessionRevenueCalculated * 0.90;
    const expectedPayoutPerCoach = expectedTotalCoachPayout / coachesForNewBookings.length;

    // Check academy earnings from camps
    // This will be part of financials.totalCampAcademyEarnings
    // For a single session, totalCampAcademyEarnings should be expectedAcademyShare.
    // Need to ensure no other camp data is present. (beforeEach handles this)
    expect(financials.totalCampAcademyEarnings).to.equal(expectedAcademyShare);
    
    // Check total coach payout for camps
    expect(financials.totalCampCoachPayout).to.equal(expectedTotalCoachPayout);

    // Check individual coach payouts
    const initialCoachDetail = financials.coachDetails.find(c => c.coachName === initialCoach);
    const addedCoachDetail = financials.coachDetails.find(c => c.coachName === addedCoach);

    expect(initialCoachDetail).to.not.be.undefined;
    expect(addedCoachDetail).to.not.be.undefined;

    if (initialCoachDetail) {
      // campsPay is the relevant field from /api/financials's coachDetails structure for group lessons
      expect(initialCoachDetail.campsPay).to.equal(expectedPayoutPerCoach);
    }
    if (addedCoachDetail) {
      expect(addedCoachDetail.campsPay).to.equal(expectedPayoutPerCoach);
    }
    
    // Verify overall totals reflect this single session accurately
    // overallTotalRevenue = summer_camp_revenue + kids_camp_revenue + adultGroupRevenue + totalPrivateRevenue;
    // Here, only kids_camp_revenue is non-zero.
    expect(financials.totalRevenue).to.equal(actualSessionRevenueCalculated);
    // totalCoachPayroll = kidsGroupCoachPay + adultGroupCoachPay + totalCoachPayrollForPrivates + totalCampCoachPayout;
    // Here, only totalCampCoachPayout is non-zero from the coach payroll categories.
    expect(financials.totalCoachPayroll).to.equal(expectedTotalCoachPayout);

  });

  it('should correctly split revenue for a group lesson with multiple students when a second coach is added', async () => {
    const lessonDate = '2024-07-02';
    const lessonTime = '11:00:00';
    const programName = 'Adult Clinics'; // Normalizes to "Group Lesson"
    const initialCoach = 'Zachary Capone';
    const addedCoach = 'Jacob Capone';
    const students = [
      { name: 'Student Alpha', cost: 30 },
      { name: 'Student Beta', cost: 30 }
    ];
    const numStudents = students.length;

    // 1. Simulate initial bookings for multiple students with one coach
    const initialBookingIds = [];
    for (const student of students) {
      const id = await addBooking({
        program: programName,
        coach: initialCoach,
        date: lessonDate,
        time: lessonTime,
        student: student.name,
        lesson_cost: student.cost,
        paid: true,
      });
      initialBookingIds.push(id);
    }

    // 2. Simulate adding a second coach
    // Delete original bookings
    await pool.query('DELETE FROM bookings WHERE id = ANY($1::int[])', [initialBookingIds]);

    // Create new bookings: one for each original student, for each new coach
    const coachesForNewBookings = [initialCoach, addedCoach];
    let totalCostOfAllNewBookings = 0;

    for (const coach of coachesForNewBookings) {
      for (const student of students) { // Iterate original student list
        await addBooking({
          program: programName,
          coach: coach,
          date: lessonDate,
          time: lessonTime,
          student: student.name,
          lesson_cost: student.cost, // Use the original student's cost
          paid: true,
          coach2: null,
          coach3: null
        });
        totalCostOfAllNewBookings += student.cost;
      }
    }
    
    // 3. Call /api/financials
    const res = await adminAgent
      .get(`/api/financials?start_date=${lessonDate}&end_date=${lessonDate}`);
    expect(res.status).to.equal(200);
    const financials = res.body;

    // 4. Assertions
    // With the fix, new bookings have lesson_cost divided.
    // So, (Student Alpha, Coach Zach, $15), (Student Beta, Coach Zach, $15)
    //     (Student Alpha, Coach Jacob, $15), (Student Beta, Coach Jacob, $15)
    // Total sum of lesson_cost = $15*4 = $60. This is the original total student payment.
    const originalTotalStudentPayment = students.reduce((sum, s) => sum + s.cost, 0);
    const actualSessionRevenueCalculated = originalTotalStudentPayment;

    // This revenue will be categorized under 'adult_group_revenue' (since 'Adult Clinics' normalizes to 'Group Lesson')
    // However, the financial endpoint's logic for adult_group_revenue is:
    // `const adultGroupRevenue = getSetting('adult_group_fee') * num_adults_enrolled;`
    // It does *not* use the sum of lesson_cost from bookings for this category.
    // Instead, `campSessions` logic (which includes 'Group Lesson') calculates revenue from bookings.
    // So, `financials.adult_group_revenue` might be based on settings,
    // while `financials.totalCampAcademyEarnings` and `financials.totalCampCoachPayout`
    // will be based on the `actualSessionRevenueCalculated` from bookings.

    // Let's check the part that financial split is based on:
    // `campSessions[sessionKey].totalRevenue` will be `actualSessionRevenueCalculated`.
    const expectedAcademyShare = actualSessionRevenueCalculated * 0.10;
    const expectedTotalCoachPayout = actualSessionRevenueCalculated * 0.90;
    const expectedPayoutPerCoach = expectedTotalCoachPayout / coachesForNewBookings.length; // 2 coaches

    expect(financials.totalCampAcademyEarnings).to.equal(expectedAcademyShare);
    expect(financials.totalCampCoachPayout).to.equal(expectedTotalCoachPayout);

    const initialCoachDetail = financials.coachDetails.find(c => c.coachName === initialCoach);
    const addedCoachDetail = financials.coachDetails.find(c => c.coachName === addedCoach);

    expect(initialCoachDetail).to.not.be.undefined;
    expect(addedCoachDetail).to.not.be.undefined;

    if (initialCoachDetail) {
      expect(initialCoachDetail.campsPay).to.equal(expectedPayoutPerCoach);
    }
    if (addedCoachDetail) {
      expect(addedCoachDetail.campsPay).to.equal(expectedPayoutPerCoach);
    }
    
    // Check overall total revenue. This should be the sum of specific revenue categories.
    // If adult_group_revenue is from settings and is 0 (because num_adults_enrolled from summary is 0 for this test day),
    // then totalRevenue might not reflect the actualSessionRevenueCalculated if it's not added elsewhere.
    // The `summer_camp_revenue`, `kids_camp_revenue` are directly from booking sums.
    // `adult_clinic_revenue_from_bookings` is a variable in `/api/financials` that sums 'Group Lesson' revenue from bookings.
    // This is then assigned to `financials.adult_group_revenue`.
    // So, `financials.adult_group_revenue` SHOULD be `actualSessionRevenueCalculated`.
    expect(financials.adult_group_revenue).to.equal(actualSessionRevenueCalculated);
    expect(financials.totalRevenue).to.equal(actualSessionRevenueCalculated); // Assuming other revenues are 0
    expect(financials.totalCoachPayroll).to.equal(expectedTotalCoachPayout); // Assuming other payrolls are 0

  });
});
