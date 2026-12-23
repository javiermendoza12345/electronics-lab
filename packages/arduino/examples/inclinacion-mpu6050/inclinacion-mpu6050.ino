// Calcula la inclinación de un MPU6050 con la gravedad que mide su acelerómetro y muestra
// también la velocidad de giro, con la biblioteca de Adafruit.
// Conexiones: SDA a A4, SCL a A5, VCC a 5V y GND a GND.
#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>
#include <Wire.h>

Adafruit_MPU6050 mpu;

void setup() {
  Serial.begin(9600);
  if (!mpu.begin()) {
    Serial.println("No se encuentra el MPU6050");
    while (true) {}
  }
  mpu.setAccelerometerRange(MPU6050_RANGE_2_G);
  mpu.setGyroRange(MPU6050_RANGE_500_DEG);
}

void loop() {
  sensors_event_t a, g, temp;
  mpu.getEvent(&a, &g, &temp);
  float alabeo = atan2(a.acceleration.y, a.acceleration.z) * RAD_TO_DEG;
  float cabeceo = atan2(-a.acceleration.x, sqrt(a.acceleration.y * a.acceleration.y + a.acceleration.z * a.acceleration.z)) * RAD_TO_DEG;
  Serial.print("X: ");
  Serial.print(alabeo, 1);
  Serial.print("  Y: ");
  Serial.print(cabeceo, 1);
  Serial.print("  Giro X: ");
  Serial.println(g.gyro.x * RAD_TO_DEG, 0);
  delay(200);
}
