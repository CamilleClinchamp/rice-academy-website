    // Global variables
    let currentDate = new Date();
    let attendanceData = {};
    let calendarClassData = {};
    
    // Initialize the page
    document.addEventListener('DOMContentLoaded', function() {
      initializeAttendance();
      updateStats();
    });
    
    // Initialize attendance functionality
    function initializeAttendance() {
      // Set up navigation buttons - now using single IDs like schedule.html
      const prevBtn = document.getElementById('prev-month');
      const nextBtn = document.getElementById('next-month');
      
      if (prevBtn) prevBtn.addEventListener('click', () => navigateMonth(-1));
      if (nextBtn) nextBtn.addEventListener('click', () => navigateMonth(1));
      
      // Load sample attendance data
      loadSampleAttendanceData();
      
      // Render initial calendar
      renderCalendar();
      
      // Add window resize listener to re-render calendar when switching between mobile/desktop
      window.addEventListener('resize', () => {
        renderCalendar();
      });
    }
    
    // Navigate between months
    async function navigateMonth(direction) {
      currentDate.setMonth(currentDate.getMonth() + direction);
      await renderCalendar();
      updateStats();
    }
    
    // Render the calendar (identical to schedule.html)
    async function renderCalendar() {
      // Fetch class data for the current month
      await fetchCalendarClassData(currentDate.getFullYear(), currentDate.getMonth());
      
      renderCalendarGrid();
      updateMonthDisplay();
      updateStats();
    }
    
    // Generate calendar days (identical to parent portal)
    function generateCalendarDays() {
      const year = currentDate.getFullYear();
      const month = currentDate.getMonth();
      const firstDay = new Date(year, month, 1);
      const lastDay = new Date(year, month + 1, 0);
      const startDate = new Date(firstDay);
      startDate.setDate(startDate.getDate() - firstDay.getDay());
      
      const days = [];
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      
      for (let i = 0; i < 42; i++) {
        const date = new Date(startDate);
        date.setDate(startDate.getDate() + i);
        const dateStr = date.toISOString().split('T')[0];
        
        const day = {
          date: date.getDate(),
          dateStr: dateStr,
          isPast: date < today,
          isWeekend: date.getDay() === 0 || date.getDay() === 6,
          isToday: dateStr === today.toISOString().split('T')[0]
        };
        
        days.push(day);
      }
      
      return days;
    }
    
    // Render calendar grid (identical to schedule.html structure)
    function renderCalendarGrid() {
      const grid = document.getElementById('calendar-grid');
      if (!grid) return;
      
      grid.innerHTML = '';
      
      const days = generateCalendarDays();
      
      days.forEach((day) => {
        const dayEl = document.createElement("div");
        let dayCssClasses = `calendar-day aspect-square rounded-lg text-sm font-medium transition-all duration-200 transform`;
        
        if (!day.date) {
          dayCssClasses += " invisible"; 
        } else {
          dayCssClasses += " hover:bg-blue-100 text-gray-700 cursor-pointer hover:scale-105";
        }
        
        dayEl.className = dayCssClasses.trim();
        dayEl.style.position = 'relative';
        
        // Add data-date attribute for today detection
        if (day.dateStr) {
          dayEl.setAttribute('data-date', day.dateStr);
        }
        
        // Create the day content with date number
        const dateNumberEl = document.createElement("div");
        dateNumberEl.className = "date-number";
        dateNumberEl.textContent = day.date;
        
        // Check if this is today's date
        if (day.isToday) {
          dateNumberEl.classList.add('today');
        }
        
        dayEl.appendChild(dateNumberEl);
        
        // Add class indicators if there's data
        const dayClasses = calendarClassData[day.dateStr] || [];
        if (dayClasses.length > 0) {
          // Check if we're on mobile or desktop
          if (window.innerWidth <= 768) {
            // Mobile: Show class program names
            const mobileIndicatorsEl = document.createElement("div");
            mobileIndicatorsEl.className = "mobile-class-indicators";
            mobileIndicatorsEl.style.cssText = "display: flex; flex-direction: column; flex-wrap: nowrap; gap: 2px; justify-content: center; align-items: center; min-height: 16px; padding: 2px; position: absolute; bottom: 8px; left: 50%; transform: translateX(-50%); z-index: 5; overflow: hidden;";
            
            // Use Promise.all to properly handle async operations
            Promise.all(dayClasses.map(async (classInfo) => {
              const classDot = document.createElement("div");
              
              // Check if this specific class type has students signed up using the helper function
              let hasStudents = await checkEnrollmentWithCorrectProgram(classInfo.dateStr, classInfo.program);
              
              classDot.className = `mobile-class-dot ${getClassTypeClass(classInfo.program, hasStudents)}`;
              classDot.title = `${classInfo.class_name} (${hasStudents ? 'Has students' : 'No students'})`;
              
              return classDot;
            })).then(dots => {
              dots.forEach(dot => mobileIndicatorsEl.appendChild(dot));
            });
            
            dayEl.appendChild(mobileIndicatorsEl);
          } else {
            // Desktop: Show class program names
            const classIndicator = document.createElement("div");
            classIndicator.className = "simple-class-indicator";
            
            // Use Promise.all to properly handle async operations
            Promise.all(dayClasses.map(async (classInfo) => {
            const classItem = document.createElement("div");
              
              // Check if this specific class type has students signed up using the helper function
              let hasStudents = await checkEnrollmentWithCorrectProgram(classInfo.dateStr, classInfo.program);
              
              classItem.className = `class-item ${getClassTypeClass(classInfo.program, hasStudents)}`;
              classItem.textContent = classInfo.program;
              classItem.title = `${classInfo.class_name} (${hasStudents ? 'Has students' : 'No students'})`;
              
              return classItem;
            })).then(items => {
              items.forEach(item => classIndicator.appendChild(item));
            });
            
            dayEl.appendChild(classIndicator);
          }
        }
        
        // Add click event
        dayEl.addEventListener('click', () => showAttendanceDetails(day.dateStr));
        
        grid.appendChild(dayEl);
      });
    }
    

    
    // Get attendance indicator class (identical to parent portal structure)
    function getAttendanceIndicatorClass(status) {
      const classMap = {
        'present': 'type-present',
        'absent': 'type-absent',
        'late': 'type-late',
        'excused': 'type-excused',
        'no-data': 'type-default'
      };
      return classMap[status] || 'type-default';
    }
    
    // Update month display
    function updateMonthDisplay() {
      const monthNames = [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'
      ];
      
      const monthName = monthNames[currentDate.getMonth()];
      const year = currentDate.getFullYear();
      const displayText = `${monthName} ${year}`;
      
      // Update display
      const monthNameEl = document.getElementById('month-name');
      if (monthNameEl) monthNameEl.textContent = displayText;
    }
    
    // Get attendance status for a date
    function getAttendanceStatus(dateStr) {
      return attendanceData[dateStr] || 'no-data';
    }
    
    // Get attendance label
    function getAttendanceLabel(status) {
      const labels = {
        'present': 'Present',
        'absent': 'Absent',
        'late': 'Late',
        'excused': 'Excused',
        'no-data': 'No Data'
      };
      return labels[status] || 'No Data';
    }
    
    // Fetch calendar class data from API (combining classes table and user_package_dates)
    async function fetchCalendarClassData(year, month) {
      try {
        const startDate = `${year}-${String(month + 1).padStart(2, '0')}-01`;
        const endDate = new Date(year, month + 1, 0).toISOString().split('T')[0];
        
        console.log('🔍 [ATTENDANCE DEBUG] Fetching calendar class data for:', startDate, 'to', endDate);
        
        // Fetch from classes table (like schedule.html does)
        const classesResponse = await fetch(`/api/classes?startDate=${startDate}&endDate=${endDate}`);
        if (!classesResponse.ok) {
          throw new Error(`HTTP error! status: ${classesResponse.status}`);
        }
        
        const classes = await classesResponse.json();
        console.log('🔍 [ATTENDANCE DEBUG] Classes API response:', classes);
        
        // Fetch from monthly attendance to see which days have students signed up
        const attendanceResponse = await fetch(`/api/instructor/monthly-attendance?year=${year}&month=${month + 1}`);
        let attendanceData = {};
        if (attendanceResponse.ok) {
          attendanceData = await attendanceResponse.json();
          console.log('🔍 [ATTENDANCE DEBUG] Attendance data:', attendanceData);
        }
        
        // Group classes by date and mark if they have students
        const classDataByDate = {};
        classes.forEach(cls => {
          // Handle both string dates and Date objects
          let dateStr;
          if (typeof cls.date === 'string') {
            dateStr = cls.date.split('T')[0];
          } else if (cls.date instanceof Date) {
            dateStr = cls.date.toISOString().split('T')[0];
          } else {
            console.error('🔍 [ATTENDANCE DEBUG] Unknown date format:', cls.date);
            return;
          }
          
          if (!classDataByDate[dateStr]) {
            classDataByDate[dateStr] = [];
          }
          
          // Transform the data to match our expected format
          // We'll check student enrollment when rendering each class
          classDataByDate[dateStr].push({
            program: cls.type,
            class_name: cls.type,
            student_count: cls.students ? cls.students.split(',').filter(s => s.trim()).length : 0,
            dateStr: dateStr
          });
        });
        
        console.log('🔍 [ATTENDANCE DEBUG] Final class data by date:', classDataByDate);
        calendarClassData = classDataByDate;
        return classDataByDate;
        
      } catch (error) {
        console.error('Error fetching calendar class data:', error);
        console.log('🔍 [ATTENDANCE DEBUG] Using fallback data due to API error');
        return getFallbackClassData(year, month);
      }
    }
    
    // Get CSS class for class type styling with grey/colored logic
    function getClassTypeClass(classType, hasStudents = false) {
      // If no students signed up, return grey class
      if (!hasStudents) {
        return 'type-grey';
      }
      
      // If students are signed up, return actual color class
      const type = classType.toLowerCase().replace(/\s+/g, '-');
      
      if (type.includes('high-performance')) {
        return 'type-performance';
      }
      if (type.includes('red-ball')) {
        return 'type-red-ball';
      }
      if (type.includes('private-lesson') || type.includes('private')) {
        return 'type-private';
      }
      if (type.includes('adult-clinics') || type.includes('adult')) {
        return 'type-adult';
      }
      
      return 'type-default';
    }
    
    // Helper function to check enrollment with correct program name mapping
    async function checkEnrollmentWithCorrectProgram(dateStr, programName) {
      // Map program names to match the attendance API expectations
      let apiProgramName = programName;
      
      // Handle Adult Clinic variations
      if (programName.includes('Adult Clinic')) {
        apiProgramName = 'Group Lesson';
      }
      // Handle High Performance variations  
      else if (programName.includes('High Performance')) {
        apiProgramName = 'Summer Camp';
      }
      // Handle Kids Camp variations
      else if (programName.includes('Kids Camp')) {
        apiProgramName = 'Kids Camp';
      }
      // Handle Red Ball
      else if (programName === 'Red Ball') {
        apiProgramName = 'Kids Camp';
      }
      
      console.log(`🔍 [HELPER DEBUG] Checking ${programName} (API: ${apiProgramName}) on ${dateStr}`);
      
      try {
        const response = await fetch(`/api/instructor/attendance?date=${dateStr}&program=${apiProgramName}`);
        if (response.ok) {
          const data = await response.json();
          const hasStudents = data.students && data.students.length > 0;
          console.log(`🔍 [HELPER DEBUG] ${programName} on ${dateStr}: ${hasStudents ? 'HAS STUDENTS' : 'NO STUDENTS'} (${data.students ? data.students.length : 0} students)`);
          return hasStudents;
        }
      } catch (error) {
        console.error(`Error checking enrollment for ${programName}:`, error);
      }
      return false;
    }
    
    // Toggle edit mode to show/hide delete buttons
    function toggleEditMode(button) {
      const modal = button.closest('.bg-white');
      const deleteButtons = modal.querySelectorAll('.delete-student-btn');
      const editText = button.querySelector('.edit-text');
      
      if (button.classList.contains('editing')) {
        // Exit edit mode
        button.classList.remove('editing');
        button.classList.remove('bg-red-600', 'hover:bg-red-700');
        button.classList.add('bg-blue-600', 'hover:bg-blue-700');
        editText.textContent = 'Edit Attendance';
        deleteButtons.forEach(btn => btn.classList.add('hidden'));
      } else {
        // Enter edit mode
        button.classList.add('editing');
        button.classList.remove('bg-blue-600', 'hover:bg-blue-700');
        button.classList.add('bg-red-600', 'hover:bg-red-700');
        editText.textContent = 'Exit Edit Mode';
        deleteButtons.forEach(btn => btn.classList.remove('hidden'));
      }
    }
    
    // Delete student from class and restore credit
    async function deleteStudentFromClass(studentId, studentName, classId, programName, dateStr) {
      // Show custom confirmation modal instead of using confirm() (which is blocked in sandboxed iframes)
      const confirmed = await showConfirmationModal(
        `Remove Student`,
        `Are you sure you want to remove ${studentName} from this class? Their credit will be restored to their account.`
      );
      
      if (!confirmed) {
        return;
      }
      
      try {
        console.log(`🗑️ [DELETE] Removing student ${studentName} (ID: ${studentId}) from class ${classId} on ${dateStr}`);
        
        // Call API to delete student and restore credit
        const response = await fetch('/api/attendance/remove-student', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            studentId: studentId,
            classId: classId,
            programName: programName,
            date: dateStr
          })
        });
        
        if (response.ok) {
          const result = await response.json();
          console.log('✅ [DELETE] Student removed successfully:', result);
          
          // Show success message with credit details
          const creditsRestored = result.creditsRestored || 1;
          const newBalance = result.newCreditBalance || 'unknown';
          const totalCredits = result.totalCredits || 'unknown';
          
          showNotification(
            `${studentName} has been removed from the class. ${creditsRestored} credit restored. New balance: ${newBalance}/${totalCredits}`, 
            'success'
          );
          
          // Refresh the modal data
          await refreshModalData(dateStr);
          
        } else {
          const error = await response.json();
          console.error('❌ [DELETE] Failed to remove student:', error);
          showNotification(`Failed to remove student: ${error.message}`, 'error');
        }
        
      } catch (error) {
        console.error('❌ [DELETE] Error removing student:', error);
        showNotification('An error occurred while removing the student.', 'error');
      }
    }
    
    // Refresh modal data after changes
    async function refreshModalData(dateStr) {
      try {
        const classData = await fetchClassDataForDate(dateStr);
        const modalClassesList = document.getElementById('modal-classes-list');
        
        if (classData && classData.length > 0) {
          renderClassesList(modalClassesList, classData, dateStr);
        } else {
          // Show no classes state
          const modalNoClasses = document.getElementById('modal-no-classes');
          modalNoClasses.classList.remove('hidden');
          modalClassesList.classList.add('hidden');
        }
      } catch (error) {
        console.error('Error refreshing modal data:', error);
      }
    }
    
    // Show notification messages
    function showNotification(message, type = 'info') {
      // Create notification element
      const notification = document.createElement('div');
      notification.className = `fixed top-4 right-4 z-50 p-4 rounded-lg shadow-lg transition-all duration-300 transform translate-x-full ${
        type === 'success' ? 'bg-green-500 text-white' :
        type === 'error' ? 'bg-red-500 text-white' :
        'bg-blue-500 text-white'
      }`;
      
      notification.innerHTML = `
        <div class="flex items-center space-x-2">
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            ${type === 'success' ? '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"></path>' :
              type === 'error' ? '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path>' :
              '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path>'}
          </svg>
          <span>${message}</span>
        </div>
      `;
      
      document.body.appendChild(notification);
      
      // Animate in
      setTimeout(() => {
        notification.classList.remove('translate-x-full');
      }, 100);
      
      // Remove after 5 seconds
      setTimeout(() => {
        notification.classList.add('translate-x-full');
        setTimeout(() => {
          document.body.removeChild(notification);
        }, 300);
      }, 5000);
    }
    
    // Custom confirmation modal (replaces confirm() which is blocked in sandboxed iframes)
    function showConfirmationModal(title, message) {
      return new Promise((resolve) => {
        // Create modal overlay
        const overlay = document.createElement('div');
        overlay.className = 'fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center p-4';
        
        // Create modal content
        const modal = document.createElement('div');
        modal.className = 'bg-white rounded-lg shadow-xl max-w-md w-full mx-4';
        
        modal.innerHTML = `
          <div class="p-6">
            <div class="flex items-center mb-4">
              <div class="w-10 h-10 bg-red-100 rounded-full flex items-center justify-center mr-3">
                <svg class="w-6 h-6 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.34 16.5c-.77.833.192 2.5 1.732 2.5z"></path>
                </svg>
              </div>
              <h3 class="text-lg font-semibold text-gray-900">${title}</h3>
            </div>
            
            <p class="text-gray-600 mb-6">${message}</p>
            
            <div class="flex space-x-3">
              <button 
                class="flex-1 px-4 py-2 bg-gray-300 text-gray-700 rounded-lg hover:bg-gray-400 transition-colors"
                id="cancel-btn">
                Cancel
              </button>
              <button 
                class="flex-1 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors"
                id="confirm-btn">
                Remove Student
              </button>
            </div>
          </div>
        `;
        
        // Add to page
        overlay.appendChild(modal);
        document.body.appendChild(overlay);
        
        // Add event listeners to buttons
        const cancelBtn = modal.querySelector('#cancel-btn');
        const confirmBtn = modal.querySelector('#confirm-btn');
        
        cancelBtn.addEventListener('click', () => {
          overlay.remove();
          document.removeEventListener('keydown', handleEscape);
          resolve(false);
        });
        
        confirmBtn.addEventListener('click', () => {
          overlay.remove();
          document.removeEventListener('keydown', handleEscape);
          resolve(true);
        });
        
        // Handle escape key
        const handleEscape = (e) => {
          if (e.key === 'Escape') {
            overlay.remove();
            document.removeEventListener('keydown', handleEscape);
            resolve(false);
          }
        };
        document.addEventListener('keydown', handleEscape);
        
        // Handle click outside modal
        overlay.addEventListener('click', (e) => {
          if (e.target === overlay) {
            overlay.remove();
            document.removeEventListener('keydown', handleEscape);
            resolve(false);
          }
        });
      });
    }

    // Fallback class data when API is not available
    function getFallbackClassData(year, month) {
      const classDataByDate = {};
      
      // Get the first day of the month and number of days
      const firstDay = new Date(year, month, 1);
      const lastDay = new Date(year, month + 1, 0);
      const daysInMonth = lastDay.getDate();
      
      // Add sample classes for demonstration
      for (let day = 1; day <= daysInMonth; day++) {
        const date = new Date(year, month, day);
        const dayOfWeek = date.getDay(); // 0 = Sunday, 1 = Monday, etc.
        const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        
        const classes = [];
        
        // High Performance classes (Monday 5-7 PM, Tuesday-Friday 10 AM-12:30 PM)
        if (dayOfWeek >= 1 && dayOfWeek <= 5) {
          classes.push({
            program: 'High Performance',
            class_name: 'High Performance Tennis',
            student_count: Math.floor(Math.random() * 5) + 3
          });
        }
        
        // Red Ball classes (Monday, Wednesday, Friday 4-5 PM)
        if (dayOfWeek === 1 || dayOfWeek === 3 || dayOfWeek === 5) {
          classes.push({
            program: 'Red Ball',
            class_name: 'Red Ball Tennis',
            student_count: Math.floor(Math.random() * 4) + 2
          });
        }
        
        // Adult Clinic (Tuesday, Thursday 6-7 PM)
        if (dayOfWeek === 2 || dayOfWeek === 4) {
          classes.push({
            program: 'Adult Clinic',
            class_name: 'Adult Tennis Clinic',
            student_count: Math.floor(Math.random() * 6) + 4
          });
        }
        
        if (classes.length > 0) {
          classDataByDate[dateStr] = classes;
        }
      }
      
      return classDataByDate;
    }
    
    // Load sample attendance data
    function loadSampleAttendanceData() {
      const today = new Date();
      const yesterday = new Date(today);
      yesterday.setDate(yesterday.getDate() - 1);
      const twoDaysAgo = new Date(today);
      twoDaysAgo.setDate(twoDaysAgo.getDate() - 2);
      
      attendanceData[formatDate(today)] = 'present';
      attendanceData[formatDate(yesterday)] = 'absent';
      attendanceData[formatDate(twoDaysAgo)] = 'late';
      
      // Add some random data for the current month
      for (let i = 1; i <= 31; i++) {
        const date = new Date(currentDate.getFullYear(), currentDate.getMonth(), i);
        if (date <= today && Math.random() > 0.3) {
          const statuses = ['present', 'absent', 'late', 'excused'];
          attendanceData[formatDate(date)] = statuses[Math.floor(Math.random() * statuses.length)];
        }
      }
    }
    
    // Format date to string
    function formatDate(date) {
      return date.toISOString().split('T')[0];
    }
    
    // Update statistics
    function updateStats() {
      const today = formatDate(new Date());
      const todayStatus = attendanceData[today] || 'no-data';
      
      // Count attendance for current week and month
      let weekCount = 0;
      let monthCount = 0;
      let totalDays = 0;
      
      const weekStart = new Date();
      weekStart.setDate(weekStart.getDate() - weekStart.getDay());
      
      for (let i = 0; i < 7; i++) {
        const date = new Date(weekStart);
        date.setDate(weekStart.getDate() + i);
        const dateStr = formatDate(date);
        if (attendanceData[dateStr] === 'present') weekCount++;
      }
      
      for (let i = 1; i <= 31; i++) {
        const date = new Date(currentDate.getFullYear(), currentDate.getMonth(), i);
        if (date <= new Date()) {
          totalDays++;
          const dateStr = formatDate(date);
          if (attendanceData[dateStr] === 'present') monthCount++;
        }
      }
      
      const avgRate = totalDays > 0 ? Math.round((monthCount / totalDays) * 100) : 0;
      
      // Update mobile stats (safely)
      const mobileTodayEl = document.getElementById('mobile-today-attendance');
      const mobileWeekEl = document.getElementById('mobile-week-attendance');
      if (mobileTodayEl) mobileTodayEl.textContent = todayStatus === 'present' ? '1' : '0';
      if (mobileWeekEl) mobileWeekEl.textContent = weekCount;
      
      // Update desktop stats (safely)
      const desktopTodayEl = document.getElementById('desktop-today-attendance');
      const desktopWeekEl = document.getElementById('desktop-week-attendance');
      const desktopMonthEl = document.getElementById('desktop-month-attendance');
      const desktopAvgEl = document.getElementById('desktop-avg-attendance');
      
      if (desktopTodayEl) desktopTodayEl.textContent = todayStatus === 'present' ? '1' : '0';
      if (desktopWeekEl) desktopWeekEl.textContent = weekCount;
      if (desktopMonthEl) desktopMonthEl.textContent = monthCount;
      if (desktopAvgEl) desktopAvgEl.textContent = `${avgRate}%`;
    }
    
    // Show attendance details modal
    async function showAttendanceDetails(dateStr) {
      if (!dateStr) return;
      
      // Show modal
      const modal = document.getElementById('attendance-modal');
      const modalDate = document.getElementById('modal-date');
      const modalSubtitle = document.getElementById('modal-subtitle');
      const modalLoading = document.getElementById('modal-loading');
      const modalNoClasses = document.getElementById('modal-no-classes');
      const modalClassesList = document.getElementById('modal-classes-list');
      const modalSummary = document.getElementById('modal-summary');
      
      // Format date for display
      const date = new Date(dateStr);
      const formattedDate = date.toLocaleDateString('en-US', { 
        weekday: 'long', 
        year: 'numeric', 
        month: 'long', 
        day: 'numeric' 
      });
      
      modalDate.textContent = formattedDate;
      modalSubtitle.textContent = 'View classes and participants for this date';
      
      // Show loading state
      modal.classList.remove('hidden');
      modalLoading.classList.remove('hidden');
      modalNoClasses.classList.add('hidden');
      modalClassesList.classList.add('hidden');
      
      try {
        // Fetch class data for this date
        const classData = await fetchClassDataForDate(dateStr);
        
        // Hide loading
        modalLoading.classList.add('hidden');
        
        if (!classData || classData.length === 0) {
          // Show no classes state
          modalNoClasses.classList.remove('hidden');
          modalSummary.textContent = 'No classes scheduled for this date';
        } else {
          // Show classes list (including empty classes)
          modalClassesList.classList.remove('hidden');
          renderClassesList(modalClassesList, classData, dateStr);
          
          // Count total scheduled classes and enrolled students
          const totalClasses = classData.length;
          const totalEnrolled = classData.reduce((sum, cls) => sum + cls.currentEnrollment, 0);
          
          if (totalEnrolled === 0) {
            modalSummary.textContent = `${totalClasses} class${totalClasses > 1 ? 'es' : ''} scheduled for this date (all empty)`;
          } else {
            modalSummary.textContent = `${totalClasses} class${totalClasses > 1 ? 'es' : ''} scheduled for this date (${totalEnrolled} student${totalEnrolled > 1 ? 's' : ''} enrolled)`;
          }
        }
      } catch (error) {
        console.error('Error fetching class data:', error);
        modalLoading.classList.add('hidden');
        modalNoClasses.classList.remove('hidden');
        modalNoClasses.innerHTML = `
          <div class="text-center py-8">
            <svg class="w-16 h-16 mx-auto mb-4 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.34 16.5c-.77.833.192 2.5 1.732 2.5z"></path>
            </svg>
            <h3 class="text-lg font-medium text-gray-900 mb-2">Error Loading Data</h3>
            <p class="text-gray-600">Failed to load class information. Please try again.</p>
          </div>
        `;
        modalSummary.textContent = 'Error loading class data';
      }
    }
    
    // Close attendance modal
    function closeAttendanceModal() {
      const modal = document.getElementById('attendance-modal');
      modal.classList.add('hidden');
    }
    
    // Fetch class data for a specific date using the same API as admin attendance tab
    async function fetchClassDataForDate(dateStr) {
      try {
        console.log('🔍 [ATTENDANCE DEBUG] Fetching class data for date:', dateStr);
        
        // First, check if there are any actual classes scheduled for this date
        const classesResponse = await fetch(`/api/classes?startDate=${dateStr}&endDate=${dateStr}`);
        if (!classesResponse.ok) {
          console.log('🔍 [ATTENDANCE DEBUG] No classes API response, returning empty array');
          return [];
        }
        
        const scheduledClasses = await classesResponse.json();
        console.log('🔍 [ATTENDANCE DEBUG] Scheduled classes for date:', scheduledClasses);
        
        if (!scheduledClasses || scheduledClasses.length === 0) {
          console.log('🔍 [ATTENDANCE DEBUG] No classes scheduled for this date');
          return [];
        }
        
        // Use the same API endpoint as admin attendance tab
        // We'll fetch data for different program types and combine them
        const programs = [
          { display: 'High Performance', api: 'Summer Camp' },
          { display: 'Adult Clinic', api: 'Group Lesson' },
          { display: 'Kids Camp', api: 'Kids Camp' }
        ];
        const allClasses = [];
        
        for (const program of programs) {
          try {
            const response = await fetch(`/api/instructor/attendance?date=${dateStr}&program=${program.api}`);
            if (response.ok) {
              const data = await response.json();
              console.log(`🔍 [ATTENDANCE DEBUG] ${program.display} data:`, data);
              
              // Only create a class object if there are students enrolled OR if there's a scheduled class for this program
              const hasStudents = data.students && data.students.length > 0;
              const hasScheduledClass = scheduledClasses.some(cls => 
                cls.type === program.display || 
                (program.display === 'High Performance' && cls.type === 'Summer Camp') ||
                (program.display === 'Adult Clinic' && cls.type === 'Group Lesson') ||
                (program.display === 'Kids Camp' && cls.type === 'Kids Camp')
              );
              
              if (hasStudents || hasScheduledClass) {
                const classObj = {
                  id: `${program.display}-${dateStr}`,
                  name: `${program.display} Tennis`,
                  time: '9:00 AM', // Default time since API doesn't provide this
                  duration: '2 hours', // Default duration
                  coach: data.coaches && data.coaches.length > 0 ? data.coaches.join(', ') : 'TBD',
                  program: program.display,
                  students: data.students ? data.students.map(student => ({ 
                    name: student.participant_name,
                    id: student.student_id,
                    packageId: student.package_id
                  })) : [],
                  maxCapacity: 8, // Default capacity
                  currentEnrollment: data.students ? data.students.length : 0
                };
                allClasses.push(classObj);
              }
            }
          } catch (error) {
            console.error(`Error fetching ${program} data:`, error);
          }
        }
        
        console.log('🔍 [ATTENDANCE DEBUG] All classes for date:', allClasses);
        return allClasses;
        
      } catch (error) {
        console.error('Error fetching class data for date:', error);
        return [];
      }
    }
    
    // Render classes list in modal
    function renderClassesList(container, classes, dateStr) {
      container.innerHTML = '';
      
      classes.forEach(classItem => {
        const classCard = document.createElement('div');
        classCard.className = 'bg-white border border-gray-200 rounded-lg p-6 hover:shadow-md transition-shadow';
        
        const enrollmentPercentage = Math.round((classItem.currentEnrollment / classItem.maxCapacity) * 100);
        const enrollmentColor = enrollmentPercentage >= 80 ? 'text-red-600' : 
                               enrollmentPercentage >= 60 ? 'text-yellow-600' : 'text-green-600';
        
        classCard.innerHTML = `
          <!-- Header Section -->
          <div class="flex flex-col sm:flex-row sm:items-start sm:justify-between mb-6">
            <div class="flex-1 mb-4 sm:mb-0">
              <div class="flex items-center mb-3">
                <div class="w-3 h-3 rounded-full bg-blue-500 mr-3"></div>
                <h4 class="text-xl font-bold text-gray-900">${classItem.name}</h4>
              </div>
              
              <!-- Class Details Grid -->
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div class="flex items-center space-x-2">
                  <svg class="w-5 h-5 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                  </svg>
                  <div>
                    <p class="text-sm font-medium text-gray-900">${classItem.time}</p>
                    <p class="text-xs text-gray-500">Start Time</p>
                  </div>
                </div>
                
                <div class="flex items-center space-x-2">
                  <svg class="w-5 h-5 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1H9a1 1 0 00-1 1v3M4 7h16"></path>
                  </svg>
                  <div>
                    <p class="text-sm font-medium text-gray-900">${classItem.duration}</p>
                    <p class="text-xs text-gray-500">Duration</p>
                  </div>
                </div>
                
                <div class="flex items-center space-x-2">
                  <svg class="w-5 h-5 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"></path>
                  </svg>
                  <div>
                    <p class="text-sm font-medium text-gray-900">${classItem.program}</p>
                    <p class="text-xs text-gray-500">Program</p>
                  </div>
                </div>
              </div>
            </div>
            
            <!-- Enrollment Status -->
            <div class="bg-gradient-to-r from-blue-50 to-indigo-50 rounded-xl p-4 border border-blue-200">
              <div class="text-center">
                <div class="text-2xl font-bold text-blue-600 mb-1">
                  ${classItem.currentEnrollment}/${classItem.maxCapacity}
                </div>
                <div class="text-sm font-medium text-blue-700 mb-2">Enrolled</div>
                
                <!-- Progress Bar -->
                <div class="w-full bg-blue-200 rounded-full h-2 mb-2">
                  <div class="bg-blue-600 h-2 rounded-full transition-all duration-300" style="width: ${enrollmentPercentage}%"></div>
                </div>
                
                <div class="text-xs text-blue-600 font-medium">${enrollmentPercentage}% Full</div>
              </div>
            </div>
          </div>
          
          <!-- Coach Section -->
          <div class="bg-gray-50 rounded-xl p-4 mb-6">
            <div class="flex items-center justify-between">
              <div class="flex items-center space-x-3">
                <svg class="w-6 h-6 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"></path>
                </svg>
                <div>
                  <h5 class="font-semibold text-gray-900">Assigned Coach</h5>
                  <p class="text-sm text-gray-600">${classItem.coach}</p>
                </div>
              </div>
              <div class="px-3 py-1 bg-blue-100 text-blue-800 text-xs font-medium rounded-full">
                Active
              </div>
            </div>
          </div>
          
          <!-- Students Section -->
          <div class="mb-6">
            <div class="flex items-center justify-between mb-4">
              <h5 class="text-lg font-semibold text-gray-900 flex items-center">
                <svg class="w-5 h-5 text-gray-600 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"></path>
                </svg>
                Enrolled Students (${classItem.students.length})
              </h5>
            </div>
            
            ${classItem.students.length > 0 ? `
              <!-- Students Grid -->
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                ${classItem.students.map(student => `
                  <div class="flex items-center justify-between bg-white border border-gray-200 rounded-lg px-4 py-3 hover:border-blue-300 transition-colors">
                    <div class="flex items-center space-x-3">
                      <div class="w-8 h-8 bg-blue-100 rounded-full flex items-center justify-center">
                        <span class="text-blue-600 font-semibold text-sm">${student.name.charAt(0).toUpperCase()}</span>
                      </div>
                      <span class="font-medium text-gray-900">${student.name}</span>
                    </div>
                    <button 
                      class="delete-student-btn hidden text-red-500 hover:text-red-700 transition-colors p-1" 
                      title="Remove student and restore credit"
                      data-student-id="${student.id || 'unknown'}"
                      data-student-name="${student.name}"
                      data-class-id="${classItem.id}"
                      onclick="deleteStudentFromClass('${student.id || 'unknown'}', '${student.name}', '${classItem.id}', '${classItem.program}', '${dateStr}')">
                      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path>
                      </svg>
                    </button>
                  </div>
                `).join('')}
              </div>
            ` : `
              <!-- Empty Class Message -->
              <div class="text-center py-8 bg-gray-50 rounded-lg border-2 border-dashed border-gray-300">
                <svg class="w-16 h-16 mx-auto mb-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"></path>
                </svg>
                <h3 class="text-lg font-medium text-gray-900 mb-2">No Students Enrolled</h3>
                <p class="text-gray-600">This class is scheduled but currently has no students enrolled.</p>
              </div>
            `}
          </div>
          
          <!-- Action Buttons -->
          <div class="border-t border-gray-200 pt-6">
            <div class="flex flex-col sm:flex-row gap-3">
              <button 
                class="flex-1 bg-blue-600 hover:bg-blue-700 text-white font-medium py-3 px-4 rounded-lg transition-colors flex items-center justify-center space-x-2"
                onclick="showExistingStudentModal('${classItem.id}', '${classItem.program}', '${dateStr}')">
                <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"></path>
                </svg>
                <span>Add Student</span>
              </button>
              
              <button 
                class="flex-1 bg-green-600 hover:bg-green-700 text-white font-medium py-3 px-4 rounded-lg transition-colors flex items-center justify-center space-x-2"
                onclick="showWalkInModal('${classItem.id}', '${classItem.program}', '${dateStr}')">
                <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 6v6m0 0v6m0-6h6m-6 0H6"></path>
                </svg>
                <span>Add Walk-In Student</span>
              </button>
              
              <button 
                class="flex-1 bg-gray-600 hover:bg-gray-700 text-white font-medium py-3 px-4 rounded-lg transition-colors flex items-center justify-center space-x-2 edit-attendance-btn"
                onclick="toggleEditMode(this)">
                <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"></path>
                </svg>
                <span class="edit-text">Edit Attendance</span>
              </button>
            </div>
          </div>
        `;
        
        container.appendChild(classCard);
      });
    }
    
    // Mobile legend functionality
    function toggleMobileLegend() {
      const mobileLegend = document.getElementById('mobile-calendar-legend');
      
      if (!mobileLegend) {
        console.log('🔍 [LEGEND DEBUG] Mobile legend not found');
        return;
      }
      
      if (window.innerWidth <= 768) {
        mobileLegend.style.display = 'flex';
        mobileLegend.style.visibility = 'visible';
        mobileLegend.style.opacity = '1';
        console.log('🔍 [LEGEND] Showing mobile legend');
      } else {
        mobileLegend.style.display = 'none';
        mobileLegend.style.visibility = 'hidden';
        mobileLegend.style.opacity = '0';
        console.log('🔍 [LEGEND] Hidden mobile legend on desktop');
      }
    }

    // Initialize mobile legend on page load
    document.addEventListener('DOMContentLoaded', function() {
      // Hide mobile legend immediately on desktop load
      if (window.innerWidth > 768) {
        const mobileLegend = document.getElementById('mobile-calendar-legend');
        if (mobileLegend) {
          mobileLegend.style.display = 'none';
          mobileLegend.style.visibility = 'hidden';
          mobileLegend.style.opacity = '0';
          console.log('🔍 [LEGEND] Immediately hidden mobile legend on desktop load');
        }
      }
      
      // Toggle legend based on screen size
      toggleMobileLegend();
    });

    // Handle window resize for mobile legend
    window.addEventListener('resize', toggleMobileLegend);

    // Ensure mobile legend is shown after calendar renders
    window.addEventListener('load', function() {
      toggleMobileLegend();
      
      // Force show mobile legend on mobile devices, hide on desktop
      const mobileLegend = document.getElementById('mobile-calendar-legend');
      if (mobileLegend) {
        if (window.innerWidth <= 768) {
          mobileLegend.style.display = 'flex';
          mobileLegend.style.visibility = 'visible';
          mobileLegend.style.opacity = '1';
          console.log('🔍 [LEGEND] Forced mobile legend visibility');
        } else {
          mobileLegend.style.display = 'none';
          mobileLegend.style.visibility = 'hidden';
          mobileLegend.style.opacity = '0';
          console.log('🔍 [LEGEND] Hidden mobile legend on desktop');
        }
      }
    });

    // Walk-In Student Modal Functions
    function showWalkInModal(classId, program, dateStr) {
      console.log('🔍 [WALK-IN] Opening modal for:', { classId, program, dateStr });
      
      // Set the class information in the modal
      document.getElementById('walk-in-class-id').value = classId;
      document.getElementById('walk-in-program').value = program;
      document.getElementById('walk-in-date').value = dateStr;
      
      // Display the class information
      document.getElementById('walk-in-program-display').textContent = program;
      document.getElementById('walk-in-class-id-display').textContent = classId;
      
      // Format the date for display
      const date = new Date(dateStr);
      const formattedDate = date.toLocaleDateString('en-US', { 
        weekday: 'long', 
        year: 'numeric', 
        month: 'long', 
        day: 'numeric' 
      });
      document.getElementById('walk-in-date-display').textContent = formattedDate;
      
      // Clear the form
      document.getElementById('walk-in-form').reset();
      
      // Show the modal
      const modal = document.getElementById('walk-in-modal');
      modal.classList.remove('hidden');
      
      // Focus on the first input
      setTimeout(() => {
        document.getElementById('walk-in-name').focus();
      }, 100);
    }
    
    function closeWalkInModal() {
      const modal = document.getElementById('walk-in-modal');
      modal.classList.add('hidden');
      
      // Clear the form
      document.getElementById('walk-in-form').reset();
    }
    
    async function submitWalkInStudent() {
      const form = document.getElementById('walk-in-form');
      const formData = new FormData(form);
      
      // Validate required fields
      const name = formData.get('name');
      const parentName = formData.get('parentName');
      const email = formData.get('email');
      
      if (!name || !parentName || !email) {
        showNotification('Please fill in all required fields (Name, Parent/Guardian, Email)', 'error');
        return;
      }
      
      // Validate email format
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email)) {
        showNotification('Please enter a valid email address', 'error');
        return;
      }
      
      try {
        // Prepare the data for the API
        const walkInData = {
          studentName: name,
          parentName: parentName,
          email: email,
          phone: formData.get('phone') || '',
          classId: formData.get('classId'),
          program: formData.get('program'),
          date: formData.get('date')
        };
        
        console.log('🔍 [WALK-IN] Submitting walk-in student:', walkInData);
        
        // Show loading state
        const submitBtn = document.querySelector('#walk-in-modal button[onclick="submitWalkInStudent()"]');
        const originalText = submitBtn.innerHTML;
        submitBtn.innerHTML = `
          <svg class="animate-spin w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"></path>
          </svg>
          <span>Adding Student...</span>
        `;
        submitBtn.disabled = true;
        
        // Call the API to add the walk-in student
        const response = await fetch('/api/attendance/add-walk-in', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(walkInData)
        });
        
        if (response.ok) {
          const result = await response.json();
          console.log('✅ [WALK-IN] Student added successfully:', result);
          
          showNotification(
            `${name} has been successfully added to the class!`, 
            'success'
          );
          
          // Close the modal
          closeWalkInModal();
          
          // Refresh the modal data to show the new student
          const dateStr = walkInData.date;
          await refreshModalData(dateStr);
          
        } else {
          const error = await response.json();
          console.error('❌ [WALK-IN] Failed to add student:', error);
          showNotification(`Failed to add student: ${error.message || 'Unknown error'}`, 'error');
        }
        
      } catch (error) {
        console.error('❌ [WALK-IN] Error adding walk-in student:', error);
        showNotification('An error occurred while adding the student. Please try again.', 'error');
      } finally {
        // Restore button state
        submitBtn.innerHTML = originalText;
        submitBtn.disabled = false;
      }
    }
    
    // Handle escape key to close walk-in modal
    document.addEventListener('keydown', function(e) {
      if (e.key === 'Escape') {
        const walkInModal = document.getElementById('walk-in-modal');
        if (!walkInModal.classList.contains('hidden')) {
          closeWalkInModal();
        }
      }
    });
    
    // Handle click outside modal to close
    document.getElementById('walk-in-modal').addEventListener('click', function(e) {
      if (e.target === this) {
        closeWalkInModal();
      }
    });

    // Global variable to store all students for search functionality
    let allStudentsData = [];
    let currentClassId = '';
    let currentProgram = '';
    let currentDateStr = '';

    // Existing Student Modal Functions
    async function showExistingStudentModal(classId, program, dateStr) {
      console.log('🔍 [EXISTING STUDENT] Opening modal for:', { classId, program, dateStr });
      
      // Store current modal context
      currentClassId = classId;
      currentProgram = program;
      currentDateStr = dateStr;
      
      // Set the class information in the modal
      document.getElementById('existing-student-class-id').value = classId;
      document.getElementById('existing-student-program').value = program;
      document.getElementById('existing-student-date').value = dateStr;
      
      // Class information is no longer displayed in the modal
      
      // Clear search input
      const searchInput = document.getElementById('student-search-input');
      searchInput.value = '';
      
      // Show the modal
      const modal = document.getElementById('existing-student-modal');
      modal.classList.remove('hidden');
      
      // Show loading state
      const loading = document.getElementById('existing-student-loading');
      const noStudents = document.getElementById('existing-student-no-students');
      const studentsList = document.getElementById('existing-student-list');
      
      loading.classList.remove('hidden');
      noStudents.classList.add('hidden');
      studentsList.classList.add('hidden');
      
      try {
        // Fetch students and their packages
        const students = await fetchExistingStudentsWithPackages(program);
        
        // Store all students data for search functionality
        allStudentsData = students;
        
        // Hide loading
        loading.classList.add('hidden');
        
        if (!students || students.length === 0) {
          // Show no students state
          noStudents.classList.remove('hidden');
          updateSearchResultsCount(0, 0);
        } else {
          // Show students list
          studentsList.classList.remove('hidden');
          renderExistingStudentsList(studentsList, students, classId, program, dateStr);
          updateSearchResultsCount(students.length, students.length);
        }
        
      } catch (error) {
        console.error('❌ [EXISTING STUDENT] Error loading students:', error);
        loading.classList.add('hidden');
        noStudents.classList.remove('hidden');
        noStudents.innerHTML = `
          <div class="text-center py-8">
            <svg class="w-16 h-16 mx-auto mb-4 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.34 16.5c-.77.833.192 2.5 1.732 2.5z"></path>
            </svg>
            <h3 class="text-lg font-medium text-gray-900 mb-2">Error Loading Students</h3>
            <p class="text-gray-600">Failed to load student information. Please try again.</p>
          </div>
        `;
      }
    }
    
    function closeExistingStudentModal() {
      const modal = document.getElementById('existing-student-modal');
      modal.classList.add('hidden');
    }
    
    async function fetchExistingStudentsWithPackages(program) {
      try {
        console.log('🔍 [EXISTING STUDENT] Fetching all students and users for program:', program);
        
        // Fetch ALL students and users with their packages
        const response = await fetch('/api/users/students');
        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`);
        }
        
        const data = await response.json();
        console.log('🔍 [EXISTING STUDENT] API response:', data);
        
        // Debug: Log the structure of each user to see if students data is included
        data.forEach((user, index) => {
          console.log(`🔍 [EXISTING STUDENT] User ${index}:`, {
            id: user.id,
            name: `${user.first_name} ${user.last_name}`,
            email: user.email,
            hasStudents: !!user.students,
            studentsCount: user.students ? user.students.length : 0,
            students: user.students
          });
        });
        
        // Return ALL users and students, regardless of credits
        console.log('🔍 [EXISTING STUDENT] Returning all users and students:', data);
        return data;
        
      } catch (error) {
        console.error('❌ [EXISTING STUDENT] Error fetching students:', error);
        throw error;
      }
    }
    
    function renderExistingStudentsList(container, students, classId, program, dateStr) {
      container.innerHTML = '';
      
      // Group students by parent to show both parent and students separately
      const groupedByParent = {};
      
      students.forEach(student => {
        const parentId = student.parent_id || student.user_id;
        if (!groupedByParent[parentId]) {
          groupedByParent[parentId] = {
            parent: {
              id: parentId,
              name: `${student.first_name || ''} ${student.last_name || ''}`.trim(),
              email: student.email,
              type: 'parent'
            },
            students: []
          };
        }
        groupedByParent[parentId].students.push(student);
      });
      
      // Create entries for each parent and their students
      Object.values(groupedByParent).forEach(group => {
        // Add parent entry
        if (group.parent.name) {
          const parentCard = createPersonCard(group.parent, [], classId, program, dateStr, 'parent');
          container.appendChild(parentCard);
        }
        
        // Add student entries
        group.students.forEach(student => {
          const studentCard = createPersonCard(student, student.packages || [], classId, program, dateStr, 'student');
          container.appendChild(studentCard);
        });
      });
    }
    
    function createPersonCard(person, packages, classId, program, dateStr, type) {
      const userCard = document.createElement('div');
      userCard.className = 'bg-white border border-gray-200 rounded-lg p-6 hover:shadow-md transition-shadow';
      
      // Get packages that match this program (regardless of credits)
      const matchingPackages = packages.filter(pkg => {
        const programMatches = pkg.program === program || 
                             (program === 'High Performance' && pkg.program === 'Summer Camp') ||
                             (program === 'Adult Clinic' && pkg.program === 'Group Lesson') ||
                             (program === 'Kids Camp' && pkg.program === 'Kids Camp');
        return programMatches;
      });
      
      // Get packages with available credits for this program
      const availablePackages = matchingPackages.filter(pkg => pkg.classes_remaining > 0);
      
      // Calculate total available credits
      const totalAvailableCredits = availablePackages.reduce((sum, pkg) => sum + pkg.classes_remaining, 0);
      
      const displayName = type === 'student' ? person.name : person.name;
      const displayId = type === 'student' ? (person.student_id || person.id) : person.id;
        
      userCard.innerHTML = `
        <!-- Person Header -->
        <div class="flex items-center justify-between mb-4">
          <div class="flex items-center space-x-3">
            <div class="w-12 h-12 ${type === 'parent' ? 'bg-green-100' : 'bg-blue-100'} rounded-full flex items-center justify-center">
              <span class="${type === 'parent' ? 'text-green-600' : 'text-blue-600'} font-semibold text-lg">${displayName ? displayName.charAt(0).toUpperCase() : 'U'}</span>
            </div>
            <div>
              <h4 class="text-lg font-semibold text-gray-900">${displayName || 'Unknown'}</h4>
              <p class="text-sm text-gray-600">${type === 'parent' ? 'Parent' : 'Student'} ID: ${displayId}</p>
              <div class="mt-1">
                <span class="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium ${type === 'parent' ? 'bg-green-100 text-green-800' : 'bg-blue-100 text-blue-800'}">
                  ${type === 'parent' ? 'Parent' : (person.type || person.relationship || 'Student')}
                </span>
              </div>
            </div>
          </div>
          <div class="text-right">
            <div class="text-sm text-gray-500">Available Credits</div>
            <div class="text-lg font-semibold ${totalAvailableCredits > 0 ? 'text-blue-600' : 'text-red-600'}">${totalAvailableCredits}</div>
          </div>
        </div>
          
          <!-- All Packages for this Program -->
          <div class="mb-4">
            <h5 class="text-sm font-medium text-gray-700 mb-2">Packages for ${program}:</h5>
            ${matchingPackages.length > 0 ? `
              <div class="space-y-2">
                ${matchingPackages.map(pkg => {
                  console.log('🔍 [PACKAGE DEBUG] Package data:', pkg);
                  const hasCredits = pkg.classes_remaining > 0;
                  const isAvailable = hasCredits;
                  return `
                    <div class="flex items-center justify-between ${isAvailable ? 'bg-gray-50' : 'bg-red-50'} rounded-lg p-3 border ${isAvailable ? 'border-gray-200' : 'border-red-200'}">
                      <div>
                        <div class="font-medium text-gray-900">${pkg.program}</div>
                        <div class="text-sm ${hasCredits ? 'text-gray-600' : 'text-red-600'}">
                          ${pkg.classes_remaining}/${pkg.total_lessons} credits remaining
                          ${!hasCredits ? ' (No credits available)' : ''}
                        </div>
                        ${pkg.student_name ? `
                          <div class="text-xs text-blue-600 mt-1">
                            <span class="font-medium">Student:</span> ${pkg.student_name}
                          </div>
                        ` : ''}
                      </div>
                      ${isAvailable ? `
                        <button 
                          class="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors"
                          onclick="console.log('🔍 [BUTTON DEBUG] Package ID:', '${pkg.id}'); addExistingStudentToClass('${displayId}', '${pkg.id}', '${classId}', '${program}', '${dateStr}', '${displayName}')">
                          Add to Class
                        </button>
                      ` : `
                        <button 
                          class="bg-gray-400 text-white px-4 py-2 rounded-lg text-sm font-medium cursor-not-allowed"
                          disabled>
                          No Credits
                        </button>
                      `}
                    </div>
                  `;
                }).join('')}
              </div>
            ` : `
              <div class="bg-yellow-50 border border-yellow-200 rounded-lg p-3">
                <div class="text-sm text-yellow-800">
                  <strong>No packages found</strong> for ${program} program
                </div>
                <div class="text-xs text-yellow-600 mt-1">
                  This user doesn't have any packages for this program type
                </div>
              </div>
            `}
          </div>
          
          <!-- All Packages Summary -->
          ${packages.length > 0 ? `
            <div class="mb-4">
              <h5 class="text-sm font-medium text-gray-700 mb-2">All Packages:</h5>
              <div class="space-y-2">
                ${packages.map(pkg => `
                  <div class="bg-gray-100 rounded-lg p-3 border">
                    <div class="flex items-center justify-between">
                      <div>
                        <div class="font-medium text-gray-900">${pkg.program}</div>
                        <div class="text-sm text-gray-600">
                          ${pkg.classes_remaining}/${pkg.total_lessons} credits remaining
                        </div>
                        ${pkg.student_name ? `
                          <div class="text-xs text-blue-600 mt-1">
                            <span class="font-medium">Student:</span> ${pkg.student_name}
                          </div>
                        ` : ''}
                      </div>
                      <span class="text-xs text-gray-500">Package ID: ${pkg.id}</span>
                    </div>
                  </div>
                `).join('')}
              </div>
            </div>
          ` : `
            <div class="mb-4">
              <div class="bg-red-50 border border-red-200 rounded-lg p-3">
                <div class="text-sm text-red-800">
                  <strong>No packages found</strong>
                </div>
                <div class="text-xs text-red-600 mt-1">
                  This user doesn't have any packages at all
                </div>
              </div>
            </div>
          `}
          
          <!-- Students List -->
          ${person.students && person.students.length > 0 ? `
            <div>
              <h5 class="text-sm font-medium text-gray-700 mb-2">Students:</h5>
              <div class="flex flex-wrap gap-2">
                ${person.students.map(student => `
                  <span class="bg-gray-100 text-gray-700 px-3 py-1 rounded-full text-sm">${student.name}</span>
                `).join('')}
              </div>
            </div>
          ` : `
            <div>
              <div class="bg-gray-50 border border-gray-200 rounded-lg p-3">
                <div class="text-sm text-gray-600">
                  No students associated with this user
                </div>
              </div>
            </div>
          `}
        `;
        
        return userCard;
    }
    
    async function addExistingStudentToClass(userId, packageId, classId, program, dateStr, studentName) {
      try {
        console.log('🔍 [EXISTING STUDENT] Adding student to class:', { userId, packageId, classId, program, dateStr, studentName });
        
        // Show loading state
        showNotification('Adding student to class...', 'info');
        
        // Call the API to add the existing student
        const response = await fetch('/api/attendance/add-existing-student', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            studentId: userId,  // The API expects studentId, not userId
            userId: userId,
            packageId: packageId,
            classId: classId,
            programName: program,
            date: dateStr,
            type: 'existing'
          })
        });
        
        if (response.ok) {
          const result = await response.json();
          console.log('✅ [EXISTING STUDENT] Student added successfully:', result);
          
          showNotification(
            `${studentName} has been successfully added to the class!`, 
            'success'
          );
          
          // Close the modal
          closeExistingStudentModal();
          
          // Refresh the modal data to show the new student
          await refreshModalData(dateStr);
          
        } else {
          const error = await response.json();
          console.error('❌ [EXISTING STUDENT] Failed to add student:', error);
          showNotification(`Failed to add student: ${error.message || 'Unknown error'}`, 'error');
        }
        
      } catch (error) {
        console.error('❌ [EXISTING STUDENT] Error adding student:', error);
        showNotification('An error occurred while adding the student. Please try again.', 'error');
      }
    }
    
    // Handle escape key to close existing student modal
    document.addEventListener('keydown', function(e) {
      if (e.key === 'Escape') {
        const existingStudentModal = document.getElementById('existing-student-modal');
        if (!existingStudentModal.classList.contains('hidden')) {
          closeExistingStudentModal();
        }
      }
    });
    
    // Handle click outside modal to close
    document.getElementById('existing-student-modal').addEventListener('click', function(e) {
      if (e.target === this) {
        closeExistingStudentModal();
      }
    });

    // Search functionality
    function setupStudentSearch() {
      const searchInput = document.getElementById('student-search-input');
      if (searchInput) {
        searchInput.addEventListener('input', handleStudentSearch);
      }
    }

    function handleStudentSearch(event) {
      const searchTerm = event.target.value.toLowerCase().trim();
      console.log('🔍 [SEARCH] Searching for:', searchTerm);
      console.log('🔍 [SEARCH] allStudentsData length:', allStudentsData.length);
      console.log('🔍 [SEARCH] allStudentsData sample:', allStudentsData.slice(0, 2));
      
      // Let's find Megan Miller specifically to see her data structure
      const meganMiller = allStudentsData.find(user => 
        user.first_name && user.first_name.toLowerCase().includes('megan') && 
        user.last_name && user.last_name.toLowerCase().includes('miller')
      );
      if (meganMiller) {
        console.log('🔍 [SEARCH] Megan Miller data structure:', meganMiller);
        console.log('🔍 [SEARCH] Megan Miller students:', meganMiller.students);
      }
      
      if (!searchTerm) {
        // Show all students if search is empty
        renderExistingStudentsList(
          document.getElementById('existing-student-list'), 
          allStudentsData, 
          currentClassId, 
          currentProgram, 
          currentDateStr
        );
        updateSearchResultsCount(allStudentsData.length, allStudentsData.length);
        return;
      }
      
      // Filter students based on search term
      const filteredStudents = allStudentsData.filter(student => {
        // Search in student name (this is the main field)
        const studentName = student.name ? student.name.toLowerCase() : '';
        if (studentName.includes(searchTerm)) {
          console.log(`🔍 [SEARCH] Found match in student name: ${student.name}`);
          return true;
        }
        
        // Search in parent name (if available)
        const parentName = `${student.first_name || ''} ${student.last_name || ''}`.toLowerCase();
        if (parentName.includes(searchTerm)) {
          console.log(`🔍 [SEARCH] Found match in parent name: ${parentName} (student: ${student.name})`);
          return true;
        }
        
        // Search in email
        if (student.email && student.email.toLowerCase().includes(searchTerm)) {
          console.log(`🔍 [SEARCH] Found match in email: ${student.email} (student: ${student.name})`);
          return true;
        }
        
        return false;
      });
      
      console.log('🔍 [SEARCH] Filtered results:', filteredStudents.length);
      
      // Update the display
      const studentsList = document.getElementById('existing-student-list');
      const noStudents = document.getElementById('existing-student-no-students');
      
      if (filteredStudents.length === 0) {
        studentsList.classList.add('hidden');
        noStudents.classList.remove('hidden');
        noStudents.innerHTML = `
          <div class="text-center py-8">
            <svg class="w-16 h-16 mx-auto mb-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path>
            </svg>
            <h3 class="text-lg font-medium text-gray-900 mb-2">No Results Found</h3>
            <p class="text-gray-600">No users or students match your search for "${searchTerm}"</p>
          </div>
        `;
      } else {
        noStudents.classList.add('hidden');
        studentsList.classList.remove('hidden');
        renderExistingStudentsList(studentsList, filteredStudents, currentClassId, currentProgram, currentDateStr);
      }
      
      updateSearchResultsCount(filteredStudents.length, allStudentsData.length);
    }

    function updateSearchResultsCount(filtered, total) {
      const resultsCount = document.getElementById('search-results-count');
      if (resultsCount) {
        if (filtered === total) {
          resultsCount.textContent = `Showing all ${total} users and students`;
        } else {
          resultsCount.textContent = `Showing ${filtered} of ${total} users and students`;
        }
      }
    }

    // Initialize search functionality when the page loads
    document.addEventListener('DOMContentLoaded', function() {
