package com.fcs.contextvoice;
import android.content.*;
import org.json.*;
import java.security.MessageDigest;
import java.nio.charset.StandardCharsets;
import java.util.*;
final class PendingVoice{
 private static String key(String u,String t)throws Exception{
  if(!GasClient.validUrl(u)||t.isEmpty())throw new Exception();
  byte[] h=MessageDigest.getInstance("SHA-256").digest((u+"\n"+t).getBytes(StandardCharsets.UTF_8));StringBuilder s=new StringBuilder();for(byte n:h)s.append(String.format("%02x",n&255));return s.toString();
 }
 private static SharedPreferences prefs(Context c){return c.getSharedPreferences("integrated_voice_pending",Context.MODE_PRIVATE);}
 static synchronized JSONArray get(Context c,String u,String t)throws Exception{return new JSONArray(prefs(c).getString(key(u,t),"[]"));}
 static synchronized void add(Context c,String u,String t,JSONObject row)throws Exception{
   JSONArray arr=get(c,u,t);arr.put(row);if(!prefs(c).edit().putString(key(u,t),arr.toString()).commit())throw new Exception("local save failed");
 }
 static synchronized void ack(Context c,String u,String t,JSONArray ids)throws Exception{
   Set<String> done=new HashSet<>();for(int i=0;i<ids.length();i++)done.add(ids.getString(i));
   JSONArray old=get(c,u,t),remaining=new JSONArray();for(int i=0;i<old.length();i++){JSONObject row=old.getJSONObject(i);if(!done.contains(row.getString("id")))remaining.put(row);}
   if(!prefs(c).edit().putString(key(u,t),remaining.toString()).commit())throw new Exception("local save failed");
 }
}
