from sqlalchemy import Column, ForeignKey, Integer
from database import Base


class MeetingAttendee(Base):
    __tablename__ = "meeting_attendees"

    meeting_id = Column(Integer, ForeignKey("meetings.id"), primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), primary_key=True)