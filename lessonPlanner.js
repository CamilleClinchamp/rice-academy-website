import React, { useState } from 'react';

const LessonPlanner = () => {
  const [coachId, setCoachId] = useState(''); // Assuming you get this from auth or a selector
  const [title, setTitle] = useState('');
  const [duration, setDuration] = useState(60); // Default duration in minutes
  const [skillLevel, setSkillLevel] = useState('Beginner');
  const [lessonDay, setLessonDay] = useState('Monday');
  const [activities, setActivities] = useState([
    { name: '', description: '', category: '', color: '#ffffff', duration: 15, position: 0 }
  ]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const handleActivityChange = (index, field, value) => {
    const newActivities = [...activities];
    if (field === 'duration' || field === 'position') {
      newActivities[index][field] = value === '' ? '' : parseInt(value, 10);
    } else {
      newActivities[index][field] = value;
    }
    setActivities(newActivities);
  };

  const addActivity = () => {
    setActivities([
      ...activities,
      { name: '', description: '', category: '', color: '#ffffff', duration: 15, position: activities.length }
    ]);
  };

  const removeActivity = (index) => {
    const newActivities = activities.filter((_, i) => i !== index);
    // Re-assign positions
    setActivities(newActivities.map((act, idx) => ({ ...act, position: idx })));
  };
  
  // Function to calculate total lesson duration from activities
  const calculateTotalLessonDuration = () => {
    return activities.reduce((total, activity) => total + (parseInt(activity.duration, 10) || 0), 0);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMessage('');
    setError('');

    const totalCalculatedDuration = calculateTotalLessonDuration();

    const lessonData = {
      coach_id: parseInt(coachId, 10), // Ensure coach_id is an integer
      title,
      duration: totalCalculatedDuration, // Use calculated duration
      skill_level: skillLevel,
      lesson_date: lessonDay,
      activities: activities.map(activity => ({
        ...activity,
        duration: parseInt(activity.duration, 10) || 0, // Ensure duration is int
        position: parseInt(activity.position, 10) // Ensure position is int
      }))
    };

    // Basic frontend validation
    if (!coachId || isNaN(parseInt(coachId, 10))) {
        setError('Coach ID is required and must be a number.');
        return;
    }
    if (!title.trim()) {
        setError('Lesson title is required.');
        return;
    }
    if (totalCalculatedDuration <= 0) {
        setError('Total lesson duration must be greater than 0. Check activity durations.');
        return;
    }
    if (activities.some(act => !act.name.trim() || act.duration <= 0 || act.position === undefined || act.position < 0)) {
        setError('All activities must have a name, a positive duration, and a valid position.');
        return;
    }


    try {
      const response = await fetch('/api/lessons', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(lessonData),
      });

      const result = await response.json();

      if (response.ok) {
        setMessage(`Lesson "${result.lesson.title}" created successfully with ID: ${result.lesson.id}`);
        // Optionally reset form:
        // setTitle('');
        // setSkillLevel('Beginner');
        // setLessonDay('Monday');
        // setActivities([{ name: '', description: '', category: '', color: '#ffffff', duration: 15, position: 0 }]);
        // setCoachId(''); 
      } else {
        setError(result.error || `Error: ${response.statusText}`);
      }
    } catch (err) {
      console.error('Failed to submit lesson:', err);
      setError('Failed to submit lesson. Check the console for more details.');
    }
  };

  return (
    <div style={{ maxWidth: '800px', margin: '20px auto', padding: '20px', border: '1px solid #ccc', borderRadius: '8px' }}>
      <h2>Create Lesson Plan</h2>
      {message && <p style={{ color: 'green' }}>{message}</p>}
      {error && <p style={{ color: 'red' }}>{error}</p>}
      <form onSubmit={handleSubmit}>
        <div>
          <label>Coach ID: </label>
          <input type="number" value={coachId} onChange={(e) => setCoachId(e.target.value)} required />
        </div>
        <br/>
        <div>
          <label>Title: </label>
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} required />
        </div>
        <br/>
        {/* Duration is now calculated from activities
        <div>
          <label>Duration (minutes): </label>
          <input type="number" value={duration} onChange={(e) => setDuration(parseInt(e.target.value, 10))} required />
        </div>
        <br/>
        */}
        <div>
          <label>Skill Level: </label>
          <select value={skillLevel} onChange={(e) => setSkillLevel(e.target.value)}>
            <option value="Beginner">Beginner</option>
            <option value="Intermediate">Intermediate</option>
            <option value="Advanced">Advanced</option>
            <option value="Pro">Pro</option>
          </select>
        </div>
        <br/>
        <div>
          <label>Lesson Day: </label>
          <select value={lessonDay} onChange={(e) => setLessonDay(e.target.value)}>
            <option value="Monday">Monday</option>
            <option value="Tuesday">Tuesday</option>
            <option value="Wednesday">Wednesday</option>
            <option value="Thursday">Thursday</option>
            <option value="Friday">Friday</option>
            <option value="Saturday">Saturday</option>
            <option value="Sunday">Sunday</option>
          </select>
        </div>
        <br/>

        <h3>Activities</h3>
        {activities.map((activity, index) => (
          <div key={index} style={{ border: '1px solid #eee', padding: '10px', marginBottom: '10px', borderRadius: '4px' }}>
            <h4>Activity {index + 1} (Position: {activity.position})</h4>
            <div>
              <label>Name: </label>
              <input
                type="text"
                value={activity.name}
                onChange={(e) => handleActivityChange(index, 'name', e.target.value)}
                required
              />
            </div>
            <div>
              <label>Description: </label>
              <textarea
                value={activity.description}
                onChange={(e) => handleActivityChange(index, 'description', e.target.value)}
              />
            </div>
            <div>
              <label>Category: </label>
              <input
                type="text"
                value={activity.category}
                onChange={(e) => handleActivityChange(index, 'category', e.target.value)}
              />
            </div>
            <div>
              <label>Color: </label>
              <input
                type="color"
                value={activity.color}
                onChange={(e) => handleActivityChange(index, 'color', e.target.value)}
              />
            </div>
            <div>
              <label>Duration (minutes): </label>
              <input
                type="number"
                value={activity.duration}
                onChange={(e) => handleActivityChange(index, 'duration', e.target.value)}
                required
                min="1"
              />
            </div>
            {/* Position is auto-managed now
            <div>
              <label>Position: </label>
              <input
                type="number"
                value={activity.position}
                onChange={(e) => handleActivityChange(index, 'position', e.target.value)}
                required
                min="0"
              />
            </div>
            */}
            <button type="button" onClick={() => removeActivity(index)} style={{ marginTop: '10px', backgroundColor: '#ff6666', color: 'white' }}>
              Remove Activity
            </button>
          </div>
        ))}
        <button type="button" onClick={addActivity} style={{ marginRight: '10px' }}>
          Add Activity
        </button>
        <button type="submit" style={{ backgroundColor: 'green', color: 'white' }}>
          Save Lesson
        </button>
      </form>
      <p>Total Lesson Duration: {calculateTotalLessonDuration()} minutes</p>
    </div>
  );
};

export default LessonPlanner;
