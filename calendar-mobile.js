// Mobile Calendar JavaScript

// Global variables
let calendar;
let coaches = [];
let selectedEvent = null;
let isEditMode = false;
let selectedDate = null;

// Initialize the application
document.addEventListener('DOMContentLoaded', function() {
  initializeCalendar();
  loadCoaches();
  loadClasses();
});

// Initialize FullCalendar for mobile
function initializeCalendar() {
  const calendarEl = document.getElementById('calendar');
  
  calendar = new FullCalendar.Calendar(calendarEl, {
    initialView: 'dayGridMonth',
    headerToolbar: {
      left: 'prev,next',
      center: 'title',
      right: 'today'
    },
    height: 'auto',
    selectable: true,
    selectMirror: true,
    dayMaxEvents: 3,
    weekends: true,
    events: [],
    select: function(info) {
      selectedDate = info.startStr;
      openCreateClassModal(info.startStr);
    },
    eventClick: function(info) {
      showEventDetails(info.event);
    },
    dateClick: function(info) {
      selectedDate = info.dateStr;
      showEventsForDate(info.dateStr);
    },
    eventDidMount: function(info) {
      // Add tooltip
      const event = info.event;
      const coachName = event.extendedProps.coachName || 'No coach assigned';
      const tooltip = `${event.title}\nCoach: ${coachName}`;
      info.el.title = tooltip;
    }
  });
  
  calendar.render();
}

// Load coaches from API
async function loadCoaches() {
  try {
    const response = await fetch('/api/coaches');
    if (response.ok) {
      coaches = await response.json();
      populateCoachCheckboxes();
    } else {
      console.error('Failed to load coaches');
      coaches = [];
      populateCoachCheckboxes();
    }
  } catch (error) {
    console.error('Error loading coaches:', error);
    coaches = [];
    populateCoachCheckboxes();
  }
}

// Populate coach checkboxes
function populateCoachCheckboxes() {
  const container = document.getElementById('coachCheckboxes');
  container.innerHTML = '';
  
  coaches.forEach(coach => {
    const checkboxItem = document.createElement('div');
    checkboxItem.className = 'coach-checkbox-item';
    checkboxItem.innerHTML = `
      <input type="checkbox" id="coach_${coach.id}" value="${coach.id}" class="coach-checkbox">
      <label for="coach_${coach.id}">${coach.full_name}</label>
    `;
    container.appendChild(checkboxItem);
  });
}

// Get selected coach IDs
function getSelectedCoachIds() {
  const checkboxes = document.querySelectorAll('.coach-checkbox:checked');
  return Array.from(checkboxes).map(cb => parseInt(cb.value));
}

// Select all coaches
function selectAllCoaches() {
  document.querySelectorAll('.coach-checkbox').forEach(cb => {
    cb.checked = true;
  });
}

// Clear all coaches
function clearAllCoaches() {
  document.querySelectorAll('.coach-checkbox').forEach(cb => {
    cb.checked = false;
  });
}

// Load classes from API
async function loadClasses() {
  try {
    console.log('Loading classes from API...');
    const response = await fetch('/api/classes');
    console.log('API response status:', response.status);
    
    if (response.ok) {
      const classes = await response.json();
      console.log('Received classes from API:', classes);
      displayClasses(classes);
    } else {
      console.error('Failed to load classes');
      displayClasses([]);
    }
  } catch (error) {
    console.error('Error loading classes:', error);
    displayClasses([]);
  }
}

// Display classes in calendar
function displayClasses(classes) {
  console.log('Displaying classes:', classes);
  
  const events = classes.map(cls => {
    const event = {
      id: cls.id,
      title: cls.type,
      start: `${cls.date}T${cls.start_time}`,
      end: `${cls.date}T${cls.end_time}`,
      className: getEventClassName(cls.type),
      extendedProps: {
        coachIds: cls.coach_ids,
        coachName: getCoachNames(cls.coach_ids),
        students: cls.students,
        notes: cls.notes
      }
    };
    console.log('Created event:', event);
    return event;
  });
  
  console.log('All events to add:', events);
  calendar.removeAllEvents();
  calendar.addEventSource(events);
}

// Get event CSS class based on type - Professional Design
function getEventClassName(type) {
  switch (type) {
    case 'High Performance':
      return 'event-high-performance';
    case 'Private Lessons':
    case 'Private Lesson':
      return 'event-private-lesson';
    case 'Adult Clinics':
    case 'Adult Clinic':
      return 'event-adult-clinic';
    case 'Red Ball':
      return 'event-red-ball';
    case 'Kids Camp':
      return 'event-kids-camp';
    case 'Group Lesson':
      return 'event-group-lesson';
    case 'Summer Camp':
      return 'event-summer-camp';
    default:
      return 'event-high-performance'; // Default to high performance styling
  }
}

// Get coach names by IDs
function getCoachNames(coachIds) {
  if (!coachIds || coachIds.length === 0) return 'No coach assigned';
  
  try {
    const ids = Array.isArray(coachIds) ? coachIds : JSON.parse(coachIds);
    const coachNames = ids.map(id => {
      const coach = coaches.find(c => c.id === id);
      return coach ? coach.full_name : `Coach ${id}`;
    });
    return coachNames.join(', ');
  } catch (e) {
    return 'Invalid coach data';
  }
}

// Show events for a specific date
function showEventsForDate(dateStr) {
  const events = calendar.getEvents();
  const dateEvents = events.filter(event => {
    const eventDate = event.start.toISOString().split('T')[0];
    return eventDate === dateStr;
  });
  
  if (dateEvents.length > 0) {
    displayEventsList(dateEvents, dateStr);
  } else {
    // No events for this date, open create modal
    openCreateClassModal(dateStr);
  }
}

// Display events list
function displayEventsList(events, dateStr) {
  const eventsSection = document.getElementById('eventsSection');
  const eventsList = document.getElementById('eventsList');
  
  eventsList.innerHTML = '';
  
  events.forEach(event => {
    const eventItem = document.createElement('div');
    eventItem.className = 'event-item';
    eventItem.onclick = () => showEventDetails(event);
    
    const status = getEventStatus(event);
    const timeRange = `${formatTime(event.start)} - ${formatTime(event.end)}`;
    
    eventItem.innerHTML = `
      <div class="event-item-header">
        <div class="event-name">${event.title}</div>
        <div class="event-status ${status.class}">${status.text}</div>
      </div>
      <div class="event-time">${timeRange}</div>
      <div class="event-coach">${event.extendedProps.coachName || 'No coach assigned'}</div>
    `;
    
    eventsList.appendChild(eventItem);
  });
  
  eventsSection.style.display = 'block';
  
  // Scroll to events section
  setTimeout(() => {
    eventsSection.scrollIntoView({ behavior: 'smooth' });
  }, 100);
}

// Get event status
function getEventStatus(event) {
  const now = new Date();
  const eventStart = new Date(event.start);
  const eventEnd = new Date(event.end);
  
  if (now < eventStart) {
    return { text: 'Upcoming', class: 'status-upcoming' };
  } else if (now >= eventStart && now <= eventEnd) {
    return { text: 'In Progress', class: 'status-in-progress' };
  } else {
    return { text: 'Done', class: 'status-done' };
  }
}

// Hide events section
function hideEventsSection() {
  document.getElementById('eventsSection').style.display = 'none';
}

// Show event details modal
function showEventDetails(event) {
  selectedEvent = event;
  const modal = document.getElementById('eventModal');
  const details = document.getElementById('eventDetails');
  
  const coachName = event.extendedProps.coachName || 'No coach assigned';
  const students = event.extendedProps.students || 'No students assigned';
  const notes = event.extendedProps.notes || 'No notes';
  const eventDate = new Date(event.start).toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
  
  details.innerHTML = `
    <div class="event-details-container">
      <div class="event-main-info">
        <div class="event-type-badge ${getEventClassName(event.title)}">
          ${event.title}
        </div>
        <div class="event-date">${eventDate}</div>
        <div class="event-time-range">
          ${formatTime(event.start)} - ${formatTime(event.end)}
        </div>
      </div>
      
      <div class="event-details-grid">
        <div class="detail-item">
          <div class="detail-label">
            Coach
          </div>
          <div class="detail-value">${coachName}</div>
        </div>
        
        <div class="detail-item">
          <div class="detail-label">
            Students
          </div>
          <div class="detail-value">${students}</div>
        </div>
        
        <div class="detail-item">
          <div class="detail-label">
            Notes
          </div>
          <div class="detail-value">${notes}</div>
        </div>
      </div>
    </div>
  `;
  
  modal.style.display = 'block';
}

// Format time for display
function formatTime(date) {
  return new Date(date).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  });
}

// Open create class modal
function openCreateClassModal(date = null) {
  isEditMode = false;
  document.getElementById('modalTitle').textContent = 'Create New Class';
  document.getElementById('classForm').reset();
  
  if (date) {
    document.getElementById('classDate').value = date;
  } else {
    document.getElementById('classDate').value = new Date().toISOString().split('T')[0];
  }
  
  document.getElementById('createClassModal').style.display = 'block';
}

// Close create class modal
function closeCreateClassModal() {
  document.getElementById('createClassModal').style.display = 'none';
  selectedEvent = null;
  isEditMode = false;
}

// Close event modal
function closeEventModal() {
  document.getElementById('eventModal').style.display = 'none';
  selectedEvent = null;
}

// Edit selected event
function editSelectedEvent() {
  if (!selectedEvent) return;
  
  isEditMode = true;
  document.getElementById('modalTitle').textContent = 'Edit Class';
  
  // Populate form with event data
  document.getElementById('classType').value = selectedEvent.title;
  
  // Set coach checkboxes
  clearAllCoaches();
  if (selectedEvent.extendedProps.coachIds) {
    selectedEvent.extendedProps.coachIds.forEach(coachId => {
      const checkbox = document.getElementById(`coach_${coachId}`);
      if (checkbox) checkbox.checked = true;
    });
  }
  document.getElementById('classDate').value = selectedEvent.start.toISOString().split('T')[0];
  
  // Set time picker values
  const startTime = selectedEvent.start.toTimeString().slice(0, 5);
  const endTime = selectedEvent.end.toTimeString().slice(0, 5);
  
  const [startHour, startMinute] = startTime.split(':');
  const [endHour, endMinute] = endTime.split(':');
  
  document.getElementById('startHour').value = startHour;
  document.getElementById('startMinute').value = startMinute;
  document.getElementById('endHour').value = endHour;
  document.getElementById('endMinute').value = endMinute;
  
  document.getElementById('students').value = selectedEvent.extendedProps.students || '';
  document.getElementById('notes').value = selectedEvent.extendedProps.notes || '';
  
  closeEventModal();
  document.getElementById('createClassModal').style.display = 'block';
}

// Delete selected event
async function deleteSelectedEvent() {
  if (!selectedEvent) return;
  
  if (confirm('Are you sure you want to delete this class?')) {
    try {
      const response = await fetch(`/api/classes/${selectedEvent.id}`, {
        method: 'DELETE'
      });
      
      if (response.ok) {
        selectedEvent.remove();
        closeEventModal();
        showNotification('Class deleted successfully', 'success');
      } else {
        throw new Error('Failed to delete class');
      }
    } catch (error) {
      console.error('Error deleting class:', error);
      showNotification('Failed to delete class', 'error');
    }
  }
}

// Handle form submission
document.getElementById('classForm').addEventListener('submit', async function(e) {
  e.preventDefault();
  
  // Get time values from time picker
  const startHour = document.getElementById('startHour').value;
  const startMinute = document.getElementById('startMinute').value;
  const endHour = document.getElementById('endHour').value;
  const endMinute = document.getElementById('endMinute').value;
  
  const startTime = startHour && startMinute ? `${startHour}:${startMinute}` : '';
  const endTime = endHour && endMinute ? `${endHour}:${endMinute}` : '';
  
  const selectedCoachIds = getSelectedCoachIds();
  const formData = {
    type: document.getElementById('classType').value,
    date: document.getElementById('classDate').value,
    start_time: startTime,
    end_time: endTime,
    coach_ids: selectedCoachIds.length > 0 ? selectedCoachIds : null,
    students: document.getElementById('students').value,
    notes: document.getElementById('notes').value
  };
  
  try {
    const url = isEditMode ? `/api/classes/${selectedEvent.id}` : '/api/classes';
    const method = isEditMode ? 'PUT' : 'POST';
    
    const response = await fetch(url, {
      method: method,
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(formData)
    });
    
    if (response.ok) {
      closeCreateClassModal();
      loadClasses(); // Reload all classes
      showNotification(
        isEditMode ? 'Class updated successfully' : 'Class created successfully',
        'success'
      );
    } else {
      throw new Error('Failed to save class');
    }
  } catch (error) {
    console.error('Error saving class:', error);
    showNotification('Failed to save class', 'error');
  }
});

// Show notification
function showNotification(message, type = 'info') {
  // Remove existing notifications
  const existingNotifications = document.querySelectorAll('.notification');
  existingNotifications.forEach(notification => notification.remove());
  
  // Create notification element
  const notification = document.createElement('div');
  notification.className = `notification ${
    type === 'success' ? 'bg-green-500 text-white' :
    type === 'error' ? 'bg-red-500 text-white' :
    'bg-blue-500 text-white'
  }`;
  notification.textContent = message;
  
  document.body.appendChild(notification);
  
  // Remove after 3 seconds
  setTimeout(() => {
    notification.remove();
  }, 3000);
}

// Close modals when clicking outside
window.onclick = function(event) {
  const eventModal = document.getElementById('eventModal');
  const createModal = document.getElementById('createClassModal');
  
  if (event.target === eventModal) {
    closeEventModal();
  }
  if (event.target === createModal) {
    closeCreateClassModal();
  }
}

// Handle mobile-specific interactions
document.addEventListener('DOMContentLoaded', function() {
  // Add touch feedback for buttons
  const buttons = document.querySelectorAll('.btn, .fab, .modal-close-btn');
  buttons.forEach(button => {
    button.addEventListener('touchstart', function() {
      this.style.transform = 'scale(0.95)';
    });
    
    button.addEventListener('touchend', function() {
      this.style.transform = '';
    });
  });
  
  // Add swipe gesture for modals (optional)
  let startY = 0;
  let currentY = 0;
  
  document.addEventListener('touchstart', function(e) {
    startY = e.touches[0].clientY;
  });
  
  document.addEventListener('touchmove', function(e) {
    currentY = e.touches[0].clientY;
    const diff = currentY - startY;
    
    // If swiping down on modal, add visual feedback
    if (diff > 50) {
      const modal = document.querySelector('.mobile-modal[style*="display: block"]');
      if (modal) {
        const modalContent = modal.querySelector('.modal-content');
        modalContent.style.transform = `translateY(${Math.min(diff, 100)}px)`;
      }
    }
  });
  
  document.addEventListener('touchend', function(e) {
    const diff = currentY - startY;
    
    // If swiped down significantly, close modal
    if (diff > 100) {
      const modal = document.querySelector('.mobile-modal[style*="display: block"]');
      if (modal) {
        const modalContent = modal.querySelector('.modal-content');
        modalContent.style.transform = '';
        
        if (modal.id === 'eventModal') {
          closeEventModal();
        } else if (modal.id === 'createClassModal') {
          closeCreateClassModal();
        }
      }
    } else {
      // Reset transform
      const modalContent = document.querySelector('.modal-content');
      if (modalContent) {
        modalContent.style.transform = '';
      }
    }
  });
}); 